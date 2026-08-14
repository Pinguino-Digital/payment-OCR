/**
 * Harness de evaluación del ORIGEN (local, sin PII).
 *
 * Corre las capturas reales de `bancos/*.jpeg` por la ruta real de extracción
 * (ExtractService → GeminiVisionProvider) y compara contra flags esperados por banco.
 * NO guarda ni imprime datos personales: solo tipo de origen y presencia de campos.
 *
 * Uso:
 *   GEMINI_API_KEY=... npx ts-node scripts/eval-origin.ts
 *   (o con .env en la raíz)
 *
 * `bancos/` está en .gitignore (PII). Este script sí se versiona.
 *
 * Estado conocido (modelo gemini-flash-lite-latest): ~11/13 imágenes OK. Casos flaky por
 * ambigüedad del comprobante (no del código):
 *  - bancaribe: muestra "Emisor: <nombre>" muy prominente Y "Celular de origen"; el modelo
 *    a veces prefiere el nombre sobre el teléfono (origin queda presente, pero origin_type=name).
 *  - banco-del-tesoro: no tiene origen; el modelo a veces toma el teléfono del DESTINATARIO.
 * Un modelo más fuerte (ej. gemini-flash-latest vía OCR_MODEL) reduce estos casos.
 */
import 'reflect-metadata';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  GatewayTimeoutException,
  Module,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../src/config/config.module';
import { ExtractModule } from '../src/extract/extract.module';
import { ExtractService } from '../src/extract/extract.service';
import type { ExtractionDto } from '../src/extract/dto/extraction.dto';
import type { OriginType } from '../src/extract/providers/ocr-provider.interface';

/** Esperados por imagen — SOLO flags no identificatorios (nada de PII). */
interface Expected {
  originType: OriginType; // tipo de origen esperado
  originPresent: boolean; // ¿origin debe venir no-null?
  originBankPresent?: boolean; // ¿hay etiqueta de banco origen? (undefined = no se evalúa)
}

const EXPECTED: Record<string, Expected> = {
  'provincial.jpeg': { originType: 'name', originPresent: true, originBankPresent: false },
  'venezuela.jpeg': { originType: 'account', originPresent: true },
  'venezuela-2.jpeg': { originType: null, originPresent: false }, // web BDV: sin origen
  'venezuela-3.jpeg': { originType: 'account', originPresent: true },
  'banesco.jpeg': { originType: 'phone', originPresent: true, originBankPresent: true },
  'mercantil.jpeg': { originType: 'account', originPresent: true },
  'bancamiga.jpeg': { originType: null, originPresent: false },
  'bancaribe.jpeg': { originType: 'phone', originPresent: true },
  'banco-del-tesoro.jpeg': { originType: null, originPresent: false },
  'banco-nacional-de-credito-BNC.jpeg': { originType: 'account', originPresent: true },
  'banco-nacional-de-credito-BNC-2.jpeg': { originType: 'account', originPresent: true },
  'exterior.jpeg': { originType: 'phone', originPresent: true, originBankPresent: true },
  'ubii-pagos.jpeg': { originType: 'account', originPresent: true, originBankPresent: true },
};

@Module({ imports: [ConfigModule, ExtractModule] })
class EvalModule {}

/** Corre la extracción devolviendo el DTO incluso si es ilegible (422 lleva el dto).
 *  Reintenta ante timeouts transitorios del proveedor (hasta `attempts` intentos). */
async function runOne(svc: ExtractService, file: Buffer, attempts = 3): Promise<ExtractionDto> {
  for (let i = 1; ; i++) {
    try {
      return await svc.extract(file, { template: 've_pago_movil', refDigits: 6, mimeType: 'image/jpeg' });
    } catch (err) {
      if (err instanceof UnprocessableEntityException) {
        return err.getResponse() as ExtractionDto;
      }
      const transient =
        err instanceof GatewayTimeoutException || err instanceof ServiceUnavailableException;
      if (transient && i < attempts) {
        continue; // timeout / 504 transitorio del proveedor: reintentar
      }
      throw err;
    }
  }
}

function checks(dto: ExtractionDto, exp: Expected): { ok: boolean; label: string }[] {
  const out = [
    { ok: dto.origin_type === exp.originType, label: `type=${dto.origin_type ?? 'null'}(esp ${exp.originType ?? 'null'})` },
    { ok: (dto.origin != null) === exp.originPresent, label: `origin=${dto.origin != null ? 'sí' : 'no'}(esp ${exp.originPresent ? 'sí' : 'no'})` },
  ];
  if (exp.originBankPresent !== undefined) {
    out.push({
      ok: (dto.origin_bank != null) === exp.originBankPresent,
      label: `bank=${dto.origin_bank != null ? 'sí' : 'no'}(esp ${exp.originBankPresent ? 'sí' : 'no'})`,
    });
  }
  return out;
}

async function main() {
  const bancosDir = join(__dirname, '..', 'bancos');
  const app = await NestFactory.createApplicationContext(EvalModule, { logger: ['error'] });
  const svc = app.get(ExtractService);

  const rows: string[] = [];
  let passImgs = 0;
  let totalChecks = 0;
  let passChecks = 0;

  for (const [name, exp] of Object.entries(EXPECTED)) {
    const path = join(bancosDir, name);
    if (!existsSync(path)) {
      rows.push(`  SKIP  ${name.padEnd(38)} (no encontrado en bancos/)`);
      continue;
    }
    let cs: { ok: boolean; label: string }[];
    try {
      const dto = await runOne(svc, readFileSync(path));
      cs = checks(dto, exp);
    } catch (e) {
      rows.push(`  ERR   ${name.padEnd(38)} ${(e as Error).message}`);
      continue;
    }
    const imgOk = cs.every((c) => c.ok);
    if (imgOk) passImgs++;
    totalChecks += cs.length;
    passChecks += cs.filter((c) => c.ok).length;
    const mark = imgOk ? '  OK  ' : ' FAIL ';
    rows.push(`${mark}${name.padEnd(38)} ${cs.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join('  ')}`);
  }

  await app.close();

  const n = Object.keys(EXPECTED).length;
  console.log('\n=== Eval de ORIGEN (bancos/) ===\n');
  console.log(rows.join('\n'));
  console.log(`\nImágenes OK: ${passImgs}/${n}   ·   checks OK: ${passChecks}/${totalChecks}\n`);
  process.exitCode = passImgs === n ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Capturador de CASOS FALLIDOS para el harness de eval.
 *
 * El loop de mejora ("aprender de cada imagen") sin ML: cuando veas una captura mal leída
 * en producción, guardala en bancos/ y registrala como caso de regresión.
 *
 *   1) Copiá la imagen a bancos/            (ej. bancos/banesco-nuevo.jpeg)
 *   2) npm run eval:add -- banesco-nuevo.jpeg
 *        → corre la extracción REAL sobre esa imagen y SIEMBRA una entrada en
 *          scripts/eval-expected.json con lo que el modelo leyó HOY, marcada "_verify".
 *   3) Abrí scripts/eval-expected.json y CORREGÍ a mano los campos que el modelo erró
 *        (esos valores corregidos son la "verdad"). Borrá "_verify" cuando termines.
 *   4) npm run eval  → el caso queda como test de regresión permanente.
 *
 * Nota: siembra con lo que el modelo devuelve para ahorrarte tipear; el valor tiene que
 * quedar CORREGIDO por vos. Un caso sin corregir (con lo que el modelo ya acierta) igual
 * sirve como test de no-regresión.
 */
import 'reflect-metadata';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Module, UnprocessableEntityException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../src/config/config.module';
import { ExtractModule } from '../src/extract/extract.module';
import { ExtractService } from '../src/extract/extract.service';
import type { ExtractionDto } from '../src/extract/dto/extraction.dto';

const BANCOS_DIR = join(__dirname, '..', 'bancos');
const EXPECTED_FILE = join(__dirname, 'eval-expected.json');
const REF_DIGITS = 6;

// Campos que sembramos (mismo set que evalúa eval.ts).
const SEED_FIELDS = [
  'legible',
  'reference',
  'amount',
  'currency',
  'date',
  'bank',
  'bank_code',
  'phone',
  'origin_type',
  'origin_bank',
  'origin_cedula',
  'is_ubii',
] as const;

@Module({ imports: [ConfigModule, ExtractModule] })
class SeedModule {}

async function main() {
  const name = process.argv[2];
  if (!name) {
    console.error('Uso: npm run eval:add -- <nombre-de-imagen-en-bancos>');
    process.exit(1);
  }
  const path = join(BANCOS_DIR, name);
  if (!existsSync(path)) {
    console.error(`No existe bancos/${name}. Copiá la captura ahí primero.`);
    process.exit(1);
  }

  // Las capturas de bancos/ son viejas: sin esto el chequeo de antigüedad las dejaría en
  // date=null. Va antes de crear el contexto, que es cuando Nest lee la config.
  process.env.OCR_DATE_MAX_AGE_DAYS = '0';
  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error'] });
  const svc = app.get(ExtractService);

  let dto: ExtractionDto;
  try {
    dto = await svc.extract(readFileSync(path), {
      template: 've_pago_movil',
      refDigits: REF_DIGITS,
      mimeType: 'image/jpeg',
    });
  } catch (err) {
    if (err instanceof UnprocessableEntityException) {
      dto = err.getResponse() as ExtractionDto;
    } else {
      await app.close();
      throw err;
    }
  }
  await app.close();

  const record = dto as unknown as Record<string, unknown>;
  const seed: Record<string, unknown> = {
    _verify: 'corregí a mano los campos que el modelo erró; borrá esta línea al terminar',
  };
  for (const f of SEED_FIELDS) seed[f] = record[f] ?? null;

  const expected: Record<string, Record<string, unknown>> = existsSync(EXPECTED_FILE)
    ? JSON.parse(readFileSync(EXPECTED_FILE, 'utf8'))
    : {};
  const existed = name in expected;
  expected[name] = seed;
  writeFileSync(EXPECTED_FILE, JSON.stringify(expected, null, 2) + '\n', 'utf8');

  console.log(
    `${existed ? 'Actualizado' : 'Agregado'}: ${name} en scripts/eval-expected.json\n` +
      `Valores sembrados (lo que el modelo leyó HOY):\n` +
      SEED_FIELDS.map((f) => `  ${f.padEnd(16)} ${JSON.stringify(record[f] ?? null)}`).join('\n') +
      `\n\n→ Abrí scripts/eval-expected.json, CORREGÍ los campos equivocados y borrá "_verify".`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

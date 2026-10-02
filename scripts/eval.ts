/**
 * Harness de evaluación FIELD-LEVEL (local, con PII → todo lo que toca está gitignoreado).
 *
 * Corre las capturas reales de `bancos/*` por la ruta real de extracción
 * (ExtractService → GeminiVisionProvider) y las compara, campo por campo, contra los
 * valores esperados en `scripts/eval-expected.json` (ver formato abajo). A diferencia de
 * `eval-origin.ts` (smoke test versionado, SOLO flags de origen sin PII), este harness
 * valida los valores reales — reference, amount, date, cédula, is_ubii, etc. — y por eso
 * su archivo de esperados vive SOLO en tu disco (`.gitignore` ya ignora eval-expected*.json).
 *
 * Uso:
 *   npm run eval                 # o: npx ts-node scripts/eval.ts   (lee GEMINI_API_KEY de .env)
 *
 * Cómo agregar un caso fallido (el loop de "aprender de cada imagen"):
 *   1) Guardá la captura mal leída en bancos/  (ej. bancos/banesco-nuevo.jpeg)
 *   2) npm run eval:add -- banesco-nuevo.jpeg  → siembra la entrada con lo que el modelo
 *      leyó HOY y marca "_verify": corregí a mano los campos equivocados en eval-expected.json.
 *   3) npm run eval  → ese caso queda como test de regresión permanente.
 *
 * Formato de scripts/eval-expected.json (solo poné los campos que querés asegurar; los
 * ausentes NO se evalúan):
 *   {
 *     "venezuela.jpeg": {
 *       "legible": true,
 *       "reference": "083606",          // últimos refDigits — casa con el match del scraper
 *       "amount": 742.81,               // tolerancia ±0.01
 *       "date": "2026-07-28",
 *       "currency": "VES",
 *       "bank": "BDV",
 *       "origin_type": "account",
 *       "origin_cedula": "V-20923864",  // se normaliza (quita puntos/guiones, mayúsculas)
 *       "is_ubii": false,
 *       "phone": null,
 *       "_notes": "opcional, para humanos — se ignora"
 *     }
 *   }
 */
import 'reflect-metadata';
import { readFileSync, existsSync } from 'node:fs';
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

// --- Comparadores por campo. `cmp(got, exp)` → boolean. peso = importancia relativa. ---
type Cmp = (got: unknown, exp: unknown) => boolean;
const eq: Cmp = (a, b) => a === b;
const eqBool: Cmp = (a, b) => Boolean(a) === Boolean(b);
const numClose: Cmp = (a, b) =>
  a == null || b == null ? a === b : Math.abs(Number(a) - Number(b)) <= 0.01;
const norm = (s: unknown) =>
  s == null ? null : String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const normText: Cmp = (a, b) => norm(a) === norm(b);
const alnum = (s: unknown) =>
  s == null ? null : String(s).replace(/[^a-z0-9]/gi, '').toUpperCase();
const normCedula: Cmp = (a, b) => alnum(a) === alnum(b);
const digits = (s: unknown) => (s == null ? null : String(s).replace(/\D/g, ''));
const normDigits: Cmp = (a, b) => digits(a) === digits(b);

interface FieldSpec {
  cmp: Cmp;
  weight: number;
}
// Los campos que NO están acá (confidence, provider, model, raw, full_reference, origin,
// origin_bank) no se evalúan aunque los pongas en el JSON. Ajustá pesos a tu gusto.
const FIELDS: Record<string, FieldSpec> = {
  reference: { cmp: eq, weight: 5 }, // lo más crítico: casa con el scraper
  legible: { cmp: eqBool, weight: 3 },
  amount: { cmp: numClose, weight: 3 },
  origin_cedula: { cmp: normCedula, weight: 3 }, // ancla de identidad (Ubii)
  date: { cmp: eq, weight: 2 },
  origin_type: { cmp: eq, weight: 2 },
  is_ubii: { cmp: eqBool, weight: 2 },
  currency: { cmp: normText, weight: 1 },
  bank: { cmp: normText, weight: 1 },
  bank_code: { cmp: eq, weight: 1 }, // string de 4 dígitos, match exacto
  origin_bank: { cmp: normText, weight: 1 },
  phone: { cmp: normDigits, weight: 1 },
};

type ExpectedMap = Record<string, Record<string, unknown>>;

@Module({ imports: [ConfigModule, ExtractModule] })
class EvalModule {}

/** Corre la extracción devolviendo el DTO incluso si es ilegible (el 422 lleva el dto). */
async function runOne(svc: ExtractService, file: Buffer): Promise<ExtractionDto> {
  try {
    return await svc.extract(file, {
      template: 've_pago_movil',
      refDigits: REF_DIGITS,
      mimeType: 'image/jpeg',
    });
  } catch (err) {
    if (err instanceof UnprocessableEntityException) {
      return err.getResponse() as ExtractionDto;
    }
    throw err;
  }
}

interface FieldResult {
  field: string;
  ok: boolean;
  weight: number;
  got: unknown;
  exp: unknown;
}

function scoreImage(dto: ExtractionDto, exp: Record<string, unknown>): FieldResult[] {
  const out: FieldResult[] = [];
  for (const [field, spec] of Object.entries(FIELDS)) {
    if (!(field in exp)) continue; // solo evaluamos lo que declaraste
    const got = (dto as unknown as Record<string, unknown>)[field];
    out.push({ field, ok: spec.cmp(got, exp[field]), weight: spec.weight, got, exp: exp[field] });
  }
  return out;
}

function fmt(v: unknown): string {
  return v === null || v === undefined ? 'null' : JSON.stringify(v);
}

async function main() {
  if (!existsSync(EXPECTED_FILE)) {
    console.error(
      `No existe ${EXPECTED_FILE}.\n` +
        `Creá casos con:  npm run eval:add -- <imagen-en-bancos>\n` +
        `(o corré el smoke test sin PII:  npm run eval:origin)`,
    );
    process.exit(1);
  }
  const expected = JSON.parse(readFileSync(EXPECTED_FILE, 'utf8')) as ExpectedMap;

  // Las capturas de bancos/ son viejas: sin esto el chequeo de antigüedad las dejaría en
  // date=null. Va antes de crear el contexto, que es cuando Nest lee la config.
  process.env.OCR_DATE_MAX_AGE_DAYS = '0';
  const app = await NestFactory.createApplicationContext(EvalModule, { logger: ['error'] });
  const svc = app.get(ExtractService);

  const rows: string[] = [];
  // Agregado por campo: te dice DÓNDE está fallando el modelo → dónde tocar el prompt.
  const perField: Record<string, { ok: number; total: number; wOk: number; wTotal: number }> = {};
  let imgsOk = 0;
  let imgsTotal = 0;

  for (const [name, exp] of Object.entries(expected)) {
    const path = join(BANCOS_DIR, name);
    if (!existsSync(path)) {
      rows.push(`  SKIP  ${name.padEnd(40)} (no está en bancos/)`);
      continue;
    }
    imgsTotal++;
    let results: FieldResult[];
    try {
      results = scoreImage(await runOne(svc, readFileSync(path)), exp);
    } catch (e) {
      rows.push(`  ERR   ${name.padEnd(40)} ${(e as Error).message}`);
      continue;
    }
    const imgOk = results.every((r) => r.ok);
    if (imgOk) imgsOk++;
    for (const r of results) {
      const f = (perField[r.field] ??= { ok: 0, total: 0, wOk: 0, wTotal: 0 });
      f.total++;
      f.wTotal += r.weight;
      if (r.ok) {
        f.ok++;
        f.wOk += r.weight;
      }
    }
    const fails = results.filter((r) => !r.ok);
    const mark = imgOk ? '  OK  ' : ' FAIL ';
    const detail = imgOk
      ? `${results.length} campos ✓`
      : fails.map((r) => `✗ ${r.field}: got ${fmt(r.got)} ≠ esp ${fmt(r.exp)}`).join('   ');
    rows.push(`${mark}${name.padEnd(40)} ${detail}`);
  }

  await app.close();

  console.log('\n=== Eval field-level (bancos/ · eval-expected.json) ===\n');
  console.log(rows.join('\n'));

  console.log('\n--- Precisión por campo (dónde enfocar el prompt) ---');
  const fieldRows = Object.entries(perField)
    .sort((a, b) => a[1].ok / a[1].total - b[1].ok / b[1].total) // peores primero
    .map(([field, s]) => {
      const pct = ((100 * s.ok) / s.total).toFixed(0).padStart(3);
      return `  ${field.padEnd(16)} ${pct}%  (${s.ok}/${s.total})`;
    });
  console.log(fieldRows.join('\n'));

  const wOk = Object.values(perField).reduce((a, s) => a + s.wOk, 0);
  const wTotal = Object.values(perField).reduce((a, s) => a + s.wTotal, 0);
  console.log(
    `\nImágenes perfectas: ${imgsOk}/${imgsTotal}   ·   ` +
      `Score ponderado: ${wTotal ? ((100 * wOk) / wTotal).toFixed(1) : '0'}%\n`,
  );
  process.exitCode = imgsOk === imgsTotal ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

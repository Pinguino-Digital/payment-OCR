/**
 * Costo real de OCR a partir de los logs del servicio.
 *
 * Uso:
 *   npx ts-node scripts/cost-from-logs.ts <archivo-de-logs.txt>
 *
 * Lee las líneas que emite ExtractService (extract.service.ts) con la forma:
 *   provider=gemini model=... template=... ms=... legible=... usage={...}
 * suma los tokens reportados por Gemini (usageMetadata) y calcula el costo
 * actual (flash-lite) y el que costaría subir a flash.
 *
 * Precios (USD por 1M tokens) — ajusta si tu alias -latest apunta a otra versión.
 * Fuente: https://ai.google.dev/gemini-api/docs/pricing
 */
const PRICES = {
  'flash-lite': { input: 0.3, output: 2.5 }, // lo que usas hoy
  flash: { input: 0.75, output: 3.75 }, // el candidato con más capacidad
} as const;

const USD_TO_COP = 4000; // ajústalo a la tasa que uses

const file = process.argv[2];
if (!file) {
  console.error('Uso: npx ts-node scripts/cost-from-logs.ts <archivo-de-logs.txt>');
  process.exit(1);
}

import { readFileSync } from 'node:fs';

const text = readFileSync(file, 'utf8');

let requests = 0;
let inputTokens = 0;
let outputTokens = 0;
let skipped = 0;

for (const line of text.split(/\r?\n/)) {
  const idx = line.indexOf('usage=');
  if (idx === -1) continue;
  // usage es el último campo → todo lo que sigue a "usage=" es el JSON.
  const jsonStr = line.slice(idx + 'usage='.length).trim();
  let usage: Record<string, unknown>;
  try {
    usage = JSON.parse(jsonStr);
  } catch {
    skipped++;
    continue;
  }
  const inp = Number(usage.promptTokenCount ?? 0);
  const out = Number(usage.candidatesTokenCount ?? 0);
  if (!inp && !out) {
    skipped++; // usage={} (respuesta sin metadata)
    continue;
  }
  requests++;
  inputTokens += inp;
  outputTokens += out;
}

const cost = (p: { input: number; output: number }) =>
  (inputTokens / 1e6) * p.input + (outputTokens / 1e6) * p.output;

const usdLite = cost(PRICES['flash-lite']);
const usdFlash = cost(PRICES.flash);
const fmt = (usd: number) => `$${usd.toFixed(4)} USD  (${Math.round(usd * USD_TO_COP).toLocaleString('es-CO')} COP)`;

console.log('\n=== Costo real desde logs ===');
console.log(`Peticiones con usage:   ${requests}`);
console.log(`Sin usage (saltadas):   ${skipped}`);
console.log(`Input tokens (total):   ${inputTokens.toLocaleString('es-CO')}`);
console.log(`Output tokens (total):  ${outputTokens.toLocaleString('es-CO')}`);
if (requests) {
  console.log(`Promedio in/out por req: ${Math.round(inputTokens / requests)} / ${Math.round(outputTokens / requests)} tokens`);
}
console.log('\n--- Costo del período ---');
console.log(`flash-lite (actual):    ${fmt(usdLite)}`);
console.log(`flash (candidato):      ${fmt(usdFlash)}`);
console.log(`Diferencia (extra):     ${fmt(usdFlash - usdLite)}   →  ${(usdFlash / usdLite || 0).toFixed(2)}x`);
console.log('');

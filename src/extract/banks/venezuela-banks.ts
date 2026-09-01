/**
 * Catálogo oficial de bancos de Venezuela (código de 4 dígitos) y el mapeador
 * determinista nombre → código, para poblar `bank_code` en la respuesta.
 *
 * El valor NO se le pide al modelo (evita códigos alucinados y no cuesta tokens):
 * se deriva del nombre que el modelo ya extrae (`bank`, o `origin_bank` de fallback).
 */

export interface VenezuelaBank {
  code: string;
  name: string;
}

/** CSV oficial (código, nombre). Los 25 bancos vigentes. */
export const VENEZUELA_BANKS: readonly VenezuelaBank[] = [
  { code: '0102', name: 'BANCO DE VENEZUELA' },
  { code: '0104', name: 'BANCO VENEZOLANO DE CREDITO' },
  { code: '0105', name: 'BANCO MERCANTIL' },
  { code: '0108', name: 'BBVA PROVINCIAL' },
  { code: '0114', name: 'BANCARIBE' },
  { code: '0115', name: 'BANCO EXTERIOR' },
  { code: '0128', name: 'BANCO CARONI' },
  { code: '0134', name: 'BANESCO' },
  { code: '0137', name: 'BANCO SOFITASA' },
  { code: '0138', name: 'BANCO PLAZA' },
  { code: '0146', name: 'BANGENTE' },
  { code: '0151', name: 'BANCO FONDO COMUN' },
  { code: '0156', name: '100% BANCO' },
  { code: '0157', name: 'DELSUR BANCO UNIVERSAL' },
  { code: '0163', name: 'BANCO DEL TESORO' },
  { code: '0168', name: 'BANCRECER' },
  { code: '0169', name: 'R4 BANCO MICROFINANCIERO C.A.' },
  { code: '0171', name: 'BANCO ACTIVO' },
  { code: '0172', name: 'BANCAMIGA BANCO UNIVERSAL, C.A.' },
  { code: '0173', name: 'BANCO INTERNACIONAL DE DESARROLLO' },
  { code: '0174', name: 'BANPLUS' },
  { code: '0175', name: 'BANCO DIGITAL DE LOS TRABAJADORES, BANCO UNIVERSAL' },
  { code: '0177', name: 'BANFANB' },
  { code: '0178', name: 'N58 BANCO DIGITAL BANCO MICROFINANCIERO S A' },
  { code: '0191', name: 'BANCO NACIONAL DE CREDITO' },
];

/**
 * Alias → código para abreviaturas que el modelo emite y que NO aparecen en el
 * nombre canónico (por eso el matcheo por nombre no las resuelve). Las claves ya
 * están normalizadas (mayúsculas, sin acentos ni puntuación).
 */
export const BANK_ALIASES: Readonly<Record<string, string>> = {
  BDV: '0102', // Banco de Venezuela
  BNC: '0191', // Banco Nacional de Crédito
  BDT: '0175', // Banco Digital de los Trabajadores
  BFC: '0151', // Banco Fondo Común
  BBVA: '0108', // BBVA Provincial
  PROVINCIAL: '0108',
};

/** Tokens-ruido que se descartan al reducir un nombre a su `core` distintivo. */
const NOISE_TOKENS = new Set([
  'BANCO',
  'UNIVERSAL',
  'MICROFINANCIERO',
  'C',
  'A',
  'S',
  'CA',
  'SA',
  'SACA',
  'DE',
  'DEL',
  'LA',
  'LOS',
  'EL',
  'Y',
]);

/** MAYÚSCULAS, sin acentos, no-alfanumérico → espacio, colapsado y sin bordes. */
function normalize(s: string): string {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita diacríticos combinantes
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** `normalize` + descarta tokens-ruido; deja el núcleo distintivo del banco. */
function core(s: string): string {
  return normalize(s)
    .split(' ')
    .filter((t) => t && !NOISE_TOKENS.has(t))
    .join(' ');
}

/** Índice core → código, precomputado desde el catálogo. */
const CORE_TO_CODE: ReadonlyMap<string, string> = new Map(
  VENEZUELA_BANKS.map((b) => [core(b.name), b.code]),
);

/**
 * Mapea un nombre de banco (tal cual lo extrae el modelo, en cualquier formato)
 * a su código oficial de 4 dígitos. Devuelve null si no se identifica: preferimos
 * null a un código equivocado.
 */
export function bankCodeFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const alias = BANK_ALIASES[normalize(name)];
  if (alias) return alias;
  return CORE_TO_CODE.get(core(name)) ?? null;
}

/**
 * Parser determinista de la fecha de un comprobante venezolano → ISO (YYYY-MM-DD).
 *
 * En Venezuela las fechas se escriben DÍA/MES/AÑO. El modelo tiende a leer
 * "01/10/2026" como formato americano (10 de enero), así que NO confiamos en su
 * conversión: le pedimos la fecha literal (`date_text`) y la parseamos acá,
 * SIEMPRE con el día primero. Ante cualquier duda devuelve null (preferimos null
 * a una fecha equivocada).
 */

const MONTHS: Record<string, number> = {
  ene: 1, enero: 1,
  feb: 2, febrero: 2,
  mar: 3, marzo: 3,
  abr: 4, abril: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6,
  jul: 7, julio: 7,
  ago: 8, agosto: 8,
  sep: 9, sept: 9, set: 9, septiembre: 9, setiembre: 9,
  oct: 10, octubre: 10,
  nov: 11, noviembre: 11,
  dic: 12, diciembre: 12,
};

/** YYYY-MM-DD / YYYY/MM/DD (año primero: sin ambigüedad). */
const YEAR_FIRST = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/;
/** DD/MM/YYYY, DD-MM-YY, D.M.YYYY… (día primero, por convención venezolana). */
const DAY_FIRST = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/;
/** "1 oct 2026", "01-Oct-2026", "1 de octubre de 2026", "01 oct. 2026". */
const MONTH_NAME = /(?<!\d)(\d{1,2})(?:\s+de\s+|[\s\-/.]+)([a-z]+)\.?(?:\s+de\s+|[\s\-/.,]+)(\d{4}|\d{2})(?!\d)/;

export function isoDateFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

  let m = YEAR_FIRST.exec(s);
  if (m) return toIso(+m[1], +m[2], +m[3]);

  m = DAY_FIRST.exec(s);
  if (m) return toIso(fullYear(m[3]), +m[2], +m[1]);

  m = MONTH_NAME.exec(s);
  if (m) {
    const month = MONTHS[m[2]];
    return month ? toIso(fullYear(m[3]), month, +m[1]) : null;
  }
  return null;
}

function fullYear(y: string): number {
  return y.length === 2 ? 2000 + +y : +y;
}

/** Arma YYYY-MM-DD solo si la fecha existe en el calendario (rechaza 31/02, mes 13…). */
function toIso(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Descarta fechas que un comprobante recién subido no puede tener: futuras o con más
 * de `maxAgeDays` días. Atrapa una inversión día/mes que se haya escapado (ej. el
 * 01/10 leído como 10 de enero). "Hoy" se calcula en hora de Caracas, que es la del
 * comprobante. `maxAgeDays <= 0` desactiva el chequeo (lo usa el eval, con capturas viejas).
 */
export function plausiblePaymentDate(
  iso: string | null,
  maxAgeDays: number,
  now: Date = new Date(),
): string | null {
  if (!iso || maxAgeDays <= 0) return iso;
  // en-CA formatea como YYYY-MM-DD.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(now);
  const ageDays = (Date.parse(today) - Date.parse(iso)) / DAY_MS;
  return ageDays >= 0 && ageDays <= maxAgeDays ? iso : null;
}

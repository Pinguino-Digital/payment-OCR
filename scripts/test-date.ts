/**
 * Prueba unitaria del parser de fechas venezolanas (venezuela-date.ts).
 * No usa red ni el modelo. Corre con: npx ts-node scripts/test-date.ts
 * Sale con código != 0 si algún caso falla.
 */
import { isoDateFromText, plausiblePaymentDate } from '../src/extract/dates/venezuela-date';

let failures = 0;
const check = (input: string | null, expected: string | null) => {
  const got = isoDateFromText(input);
  const ok = got === expected;
  if (!ok) failures++;
  console.log(
    `${ok ? 'OK  ' : 'FAIL'}  ${JSON.stringify(input)} → ${got} (esperado ${expected})`,
  );
};

// 1) Día primero SIEMPRE (el bug: 01/10 se leía como 10 de enero).
check('01/10/2026', '2026-10-01');
check('10/01/2026', '2026-01-10');
check('1/10/2026', '2026-10-01');
check('1/10/26', '2026-10-01');
check('01-10-2026', '2026-10-01');
check('01.10.2026', '2026-10-01');
check('28/07/2026', '2026-07-28');

// 2) Con hora pegada.
check('01/10/2026 14:32', '2026-10-01');
check('01/10/2026 02:32 p.m.', '2026-10-01');
check('01/10/2026, 2:32:10 PM', '2026-10-01');

// 3) ISO / año primero (si el modelo devuelve `date` ya convertido).
check('2026-10-01', '2026-10-01');
check('2026/10/01', '2026-10-01');

// 4) Mes en texto.
check('1 de octubre de 2026', '2026-10-01');
check('01 oct. 2026', '2026-10-01');
check('01-Oct-2026', '2026-10-01');
check('1 Oct 2026 14:32', '2026-10-01');
check('15 de septiembre de 2026', '2026-09-15');
check('3 Dic 2026', '2026-12-03');

// 5) Con etiqueta o día de la semana delante.
check('Fecha: 01/10/2026', '2026-10-01');
check('Jueves, 1 de octubre de 2026', '2026-10-01');
check('Fecha y hora: 2026-10-01 14:32', '2026-10-01');

// 6) Fechas imposibles y basura → null.
check('31/02/2026', null);
check('13/13/2026', null);
check('00/10/2026', null);
check('1 de foo de 2026', null);
check('hoy', null);
check('', null);
check(null, null);

// 7) Plausibilidad: "hoy" = 2026-10-02 en Caracas, máximo 30 días.
// 01:30 UTC del 3/10 sigue siendo 2/10 en Caracas (UTC-4).
const NOW = new Date('2026-10-03T01:30:00Z');
const plausible = (iso: string | null, expected: string | null) => {
  const got = plausiblePaymentDate(iso, 30, NOW);
  const ok = got === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  plausible(${JSON.stringify(iso)}) → ${got} (esperado ${expected})`);
};
plausible('2026-10-01', '2026-10-01'); // ayer
plausible('2026-10-02', '2026-10-02'); // hoy en Caracas
plausible('2026-10-03', null); // futuro en Caracas (aunque en UTC ya sea 3/10)
plausible('2026-09-02', '2026-09-02'); // justo 30 días
plausible('2026-09-01', null); // 31 días
plausible('2026-01-10', null); // el bug: 01/10 leído como 10 de enero
plausible('2026-11-10', null); // 11/10 invertido → futuro
plausible(null, null);
const off = plausiblePaymentDate('2026-01-10', 0, NOW);
if (off !== '2026-01-10') failures++;
console.log(`${off === '2026-01-10' ? 'OK  ' : 'FAIL'}  maxAgeDays=0 desactiva el chequeo → ${off}`);

console.log(`\n${failures === 0 ? 'TODOS OK' : `${failures} FALLARON`}`);
process.exit(failures === 0 ? 0 : 1);

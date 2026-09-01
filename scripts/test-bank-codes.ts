/**
 * Prueba unitaria del mapeador nombre → código de banco (venezuela-banks.ts).
 * No usa red ni el modelo. Corre con: npx ts-node scripts/test-bank-codes.ts
 * Sale con código != 0 si algún caso falla.
 */
import {
  VENEZUELA_BANKS,
  bankCodeFromName,
} from '../src/extract/banks/venezuela-banks';

let failures = 0;
const check = (input: string | null, expected: string | null) => {
  const got = bankCodeFromName(input);
  const ok = got === expected;
  if (!ok) failures++;
  console.log(
    `${ok ? 'OK  ' : 'FAIL'}  ${JSON.stringify(input)} → ${got} (esperado ${expected})`,
  );
};

// 1) Cada nombre canónico mapea a su propio código.
for (const { code, name } of VENEZUELA_BANKS) check(name, code);

// 2) Alias y formatos reales observados del modelo.
check('BDV', '0102');
check('BNC', '0191');
check('BDT', '0175');
check('BFC', '0151');
check('BBVA', '0108');
check('Provincial', '0108');
check('BBVA Provincial', '0108');
check('Bancamiga', '0172');
check('Bancamiga Banco Universal, C.A.', '0172');
check('BANESCO BANCO UNIVERSAL S.A.C.A.', '0134');
check('Mercantil', '0105');
check('Banco de Venezuela', '0102');
check('Banco Digital de los Trabajadores', '0175');

// 3) Basura → null (preferimos null a un código equivocado).
check(null, null);
check('', null);
check('no-existe', null);
check('Bank of America', null);

console.log(`\n${failures === 0 ? 'TODOS OK' : `${failures} FALLARON`}`);
process.exit(failures === 0 ? 0 : 1);

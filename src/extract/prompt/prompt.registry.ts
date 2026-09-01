import { Injectable } from '@nestjs/common';
import type { Template } from '../dto/extract-query.dto';

const PROMPTS: Record<Template, string> = {
  ve_pago_movil: [
    'Esta es la captura de un comprobante de pago móvil venezolano',
    '(BDV, Banesco, Mercantil, Provincial, BNC, Banco Nacional de Crédito, wallets, etc.).',
    'Extrae, leyendo SOLO lo que está en la imagen:',
    '- full_reference: el número de referencia / operación COMPLETO (solo dígitos, sin espacios).',
    '- amount: el monto en bolívares como número (usa punto decimal).',
    '- currency: la moneda (normalmente "VES").',
    '- date: la fecha en formato YYYY-MM-DD.',
    '- bank: el banco de QUIEN PAGA / emite el comprobante (la app o el logo/encabezado del',
    '  comprobante), el MISMO banco que origin_bank. NUNCA el banco DESTINO / beneficiario /',
    '  receptor. Ej.: si el pago es DESDE la app de Bancamiga HACIA una cuenta de Banco de Venezuela,',
    '  bank es "Bancamiga", NO "Banco de Venezuela". Abreviatura corta si es evidente',
    '  (ej. "BDV", "Banesco", "Bancamiga", "Mercantil").',
    '- phone: el teléfono destino si aparece, si no null.',
    '- origin: quién ENVÍA/PAGA (el ordenante), NUNCA quién recibe. Un comprobante tiene un lado ORIGEN',
    '  (emisor/pagador) y un lado DESTINO (beneficiario/receptor); origin es SOLO el lado origen.',
    '  IMPORTANTE: NO uses nunca datos del DESTINO como origin — ignora todo lo etiquetado "Destino",',
    '  "Beneficiario", "Telf/Teléfono beneficiario", "Receptor", "Banco Receptor", "Banco destino",',
    '  "Al Número", o un "Teléfono"/"Número"/"Identificación" que esté junto al bloque del receptor.',
    '  Muchos comprobantes de SALIDA (ej. BDT/Banco Digital de los Trabajadores) muestran SOLO datos del',
    '  destino: un "Teléfono" y un "Número de Identificación" que pertenecen a QUIEN RECIBE — esos NO son',
    '  origin. Regla dura: origin NUNCA puede ser igual al phone (teléfono destino); si el único teléfono',
    '  visible es el del destino, origin es null. Elige origin así, en este orden:',
    '  (1) Si hay una cuenta o teléfono ETIQUETADO como origen ("Origen", "Cuenta origen", "Cuenta',
    '  debitada", "Número/Celular de origen", "Desde Número", "Cuenta/Teléfono" del pagador), usa ese',
    '  valor EXACTO, con su enmascarado (ej. "0102****8335", "Cta. Ahorro ***6666", "04**-***7111").',
    '  (2) Si NO hay cuenta ni teléfono de origen, pero sí el NOMBRE de la PERSONA que paga (arriba del',
    '  comprobante o bajo "Emisor"/"Ordenante"), usa ese nombre. No uses nombres de banco, de la app,',
    '  del beneficiario, ni títulos ("Pago móvil exitoso").',
    '  (3) Si no hay dato de origen (solo se ven datos del destino), null.',
    '  Si aparecen a la vez un nombre de emisor y una cuenta/teléfono de origen, usa la cuenta/teléfono.',
    '- origin_type: "account" si origin es una cuenta, "phone" si es un celular/teléfono,',
    '  "name" si origin es el nombre del pagador (solo caso 2). Si origin es null, null.',
    '- origin_bank: el banco de ORIGEN de los fondos, bajo etiquetas como "Banco Emisor", "Banco',
    '  Origen", "Banco Origen de los Fondos"; si no hay etiqueta, es el banco de la app del comprobante',
    '  (logo/encabezado), que es el banco de quien paga. Usa el NOMBRE COMPLETO del banco, NO la sigla:',
    '  si ves la sigla junto al nombre completo (ej. el logo "BDT" con "Banco Digital de los Trabajadores"',
    '  debajo), escribe "Banco Digital de los Trabajadores", no "BDT". Ejemplos: "BANCO EXTERIOR",',
    '  "VENEZOLANO DE CRÉDITO", "Banco Digital de los Trabajadores". Si no se identifica el banco, null.',
    '- origin_cedula: la cédula/documento de quien ENVÍA/PAGA (el ordenante), en la sección ORIGEN',
    '  ("Banco Origen", "Emisor", "Ordenante", "Cuenta/Teléfono" del pagador), ej. "V-20923864".',
    '  Aplica la MISMA disciplina ORIGEN-vs-DESTINO que origin: NUNCA uses la cédula del DESTINO/',
    '  Beneficiario/Receptor (la cuenta que RECIBE). Un "Número de Identificación"/RIF/cédula que aparece',
    '  junto a "Banco destino"/"Banco receptor" es del RECEPTOR → NO lo uses (ej. BDT muestra el RIF del',
    '  comercio que recibe). Un RIF de empresa (empieza con J o G) casi siempre es del comercio receptor,',
    '  no del pagador. Un comprobante puede mostrar dos cédulas — una bajo',
    '  "Banco Destino" (receptor) y otra bajo "Banco Origen" (pagador): usa SOLO la del origen. Cópiala',
    '  tal cual aparece, con o sin la letra de nacionalidad (V/E/J). Si no aparece la del origen, null.',
    '- is_ubii: true SOLO si el comprobante indica que la transacción se hizo desde la billetera Ubii',
    '  (texto como "Transacción realizada desde Ubii", "Ubii", o el logo Ubii). Si no, false.',
    '- confidence: qué tan seguro estás de la referencia, entre 0 y 1.',
    'Reglas: NO inventes ni completes dígitos. Si no puedes leer la referencia con claridad,',
    'responde legible:false y deja full_reference en null.',
  ].join(' '),

  generic: [
    'Esta es la captura de un comprobante de pago.',
    'Extrae, leyendo SOLO lo que está en la imagen:',
    'full_reference (número de referencia/operación, solo dígitos), amount (número),',
    'currency, date (YYYY-MM-DD), bank (banco del comprobante), phone destino (o null),',
    'origin (cuenta/teléfono origen tal cual aparece con enmascarado; si no hay, el NOMBRE de quien paga; o null),',
    'origin_type ("account" | "phone" | "name" | null según qué sea el origen),',
    'origin_bank (banco emisor/origen de los fondos como texto, o null),',
    'confidence (0 a 1). No inventes dígitos; si la referencia no es legible, legible:false.',
  ].join(' '),
};

@Injectable()
export class PromptRegistry {
  get(template: Template): string {
    return PROMPTS[template] ?? PROMPTS.generic;
  }
}

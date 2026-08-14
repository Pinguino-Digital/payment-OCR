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
    '- bank: el banco emisor (abreviatura corta si es evidente, ej. "BDV", "Banesco", "Mercantil").',
    '- phone: el teléfono destino si aparece, si no null.',
    '- origin: la cuenta o teléfono ORIGEN tal cual aparece (campos como "Origen", "Cuenta origen",',
    '  "Número celular de origen"). Cópialo EXACTO, incluyendo el enmascarado (ej. "0102****7113",',
    '  "Cta. Corriente *7214", "04**-***1294"). Si no aparece, null.',
    '- origin_type: "account" si el origen es una cuenta bancaria, "phone" si es un número de celular/teléfono, si no null.',
    '- confidence: qué tan seguro estás de la referencia, entre 0 y 1.',
    'Reglas: NO inventes ni completes dígitos. Si no puedes leer la referencia con claridad,',
    'responde legible:false y deja full_reference en null.',
  ].join(' '),

  generic: [
    'Esta es la captura de un comprobante de pago.',
    'Extrae, leyendo SOLO lo que está en la imagen:',
    'full_reference (número de referencia/operación, solo dígitos), amount (número),',
    'currency, date (YYYY-MM-DD), bank (banco emisor), phone destino (o null),',
    'origin (cuenta/teléfono origen tal cual aparece, enmascarado incluido, o null),',
    'origin_type ("account" | "phone" | null según qué sea el origen),',
    'confidence (0 a 1). No inventes dígitos; si la referencia no es legible, legible:false.',
  ].join(' '),
};

@Injectable()
export class PromptRegistry {
  get(template: Template): string {
    return PROMPTS[template] ?? PROMPTS.generic;
  }
}

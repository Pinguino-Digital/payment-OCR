import { ApiProperty } from '@nestjs/swagger';
import type { OriginType, RawExtraction } from '../providers/ocr-provider.interface';

/** Contrato de salida normalizado, agnóstico de banco (ver README). */
export class ExtractionDto {
  @ApiProperty({ example: true, description: 'Si la referencia se pudo leer con claridad.' })
  legible: boolean;

  @ApiProperty({
    nullable: true,
    example: '083606',
    description: 'Últimos N (refDigits) de full_reference; casa con el match por sufijo del scraper.',
  })
  reference: string | null;

  @ApiProperty({ nullable: true, example: '0677222083606', description: 'Referencia/operación completa (solo dígitos).' })
  full_reference: string | null;

  @ApiProperty({ nullable: true, example: 742.81 })
  amount: number | null;

  @ApiProperty({ nullable: true, example: 'VES' })
  currency: string | null;

  @ApiProperty({
    nullable: true,
    example: '2026-07-28',
    description:
      'Fecha ISO (YYYY-MM-DD). Se parsea en el servidor desde la fecha literal del ' +
      'comprobante con el DÍA primero (DD/MM/YYYY). null si no se puede leer, si es ' +
      'futura o si tiene más de OCR_DATE_MAX_AGE_DAYS días (30 por defecto).',
  })
  date: string | null;

  @ApiProperty({ nullable: true, example: 'BDV' })
  bank: string | null;

  @ApiProperty({ nullable: true, example: null, description: 'Teléfono destino, si aparece.' })
  phone: string | null;

  @ApiProperty({
    nullable: true,
    example: '0102****7113',
    description:
      'ORIGEN del pago (quién paga) tal cual aparece: cuenta o teléfono (suele venir ' +
      'enmascarado), o el nombre del emisor cuando origin_type === "name" (ej. Provincial).',
  })
  origin: string | null;

  @ApiProperty({
    nullable: true,
    enum: ['account', 'phone', 'name'],
    example: 'account',
    description:
      'Cómo interpretar `origin`: "account" (cuenta origen), "phone" (celular origen) o ' +
      '"name" (nombre de quien paga, cuando no hay cuenta ni teléfono).',
  })
  origin_type: OriginType;

  @ApiProperty({
    nullable: true,
    example: 'BANCO EXTERIOR',
    description:
      'Banco emisor/origen de los fondos, distinto de `bank` (banco del comprobante). ' +
      'Alimenta `bancoOrigen` en la conciliación.',
  })
  origin_bank: string | null;

  @ApiProperty({
    nullable: true,
    example: '0102',
    description:
      'Código oficial de 4 dígitos del banco, derivado en el servidor a partir de ' +
      '`bank` (o `origin_bank` si `bank` no mapea). null si el banco no se identifica.',
  })
  bank_code: string | null;

  @ApiProperty({
    nullable: true,
    example: 'V-20923864',
    description:
      'Cédula/documento del ORDENANTE (quién paga), sección origen, tal cual aparece. ' +
      'NUNCA la del destino/receptor. Ancla de identidad para billeteras (Ubii).',
  })
  origin_cedula: string | null;

  @ApiProperty({
    example: false,
    description:
      'true si la transacción se hizo desde la billetera Ubii (que "presta" el pago móvil ' +
      'y muestra un teléfono/cuenta de origen que varía entre pagos).',
  })
  is_ubii: boolean;

  @ApiProperty({ nullable: true, example: 0.98, description: 'Confianza del modelo (0 a 1).' })
  confidence: number | null;

  @ApiProperty({ example: 'gemini' })
  provider: string;

  @ApiProperty({ example: 'gemini-2.5-flash-lite' })
  model: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Respuesta cruda del modelo, para depurar.',
  })
  raw: RawExtraction;
}

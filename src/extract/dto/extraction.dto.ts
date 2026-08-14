import { ApiProperty } from '@nestjs/swagger';
import type { RawExtraction } from '../providers/ocr-provider.interface';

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

  @ApiProperty({ nullable: true, example: '2026-07-28', description: 'Fecha ISO (YYYY-MM-DD).' })
  date: string | null;

  @ApiProperty({ nullable: true, example: 'BDV' })
  bank: string | null;

  @ApiProperty({ nullable: true, example: null, description: 'Teléfono destino, si aparece.' })
  phone: string | null;

  @ApiProperty({
    nullable: true,
    example: '0102****7113',
    description:
      'Cuenta o teléfono ORIGEN tal cual aparece en el comprobante (suele venir enmascarado).',
  })
  origin: string | null;

  @ApiProperty({
    nullable: true,
    enum: ['account', 'phone'],
    example: 'account',
    description: 'Tipo de origen leído: "account" (cuenta origen) o "phone" (celular origen).',
  })
  origin_type: 'account' | 'phone' | null;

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

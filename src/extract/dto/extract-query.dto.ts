import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const TEMPLATES = ['ve_pago_movil', 'generic'] as const;
export type Template = (typeof TEMPLATES)[number];

export class ExtractQueryDto {
  @ApiPropertyOptional({
    enum: TEMPLATES,
    default: 've_pago_movil',
    description: 'Plantilla de prompt por país/tipo de comprobante.',
  })
  @IsOptional()
  @IsIn(TEMPLATES)
  template: Template = 've_pago_movil';

  @ApiPropertyOptional({
    default: 6,
    minimum: 4,
    maximum: 20,
    description:
      'Cuántos dígitos finales de la referencia devolver en `reference` (match por sufijo del scraper).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(4)
  @Max(20)
  refDigits = 6;
}

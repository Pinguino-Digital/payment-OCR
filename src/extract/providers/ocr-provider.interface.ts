/**
 * Salida cruda del Vision LLM, antes de normalizar/validar la referencia.
 * Todos los campos son opcionales/nullables: el modelo puede no leer alguno.
 */
export interface RawExtraction {
  legible: boolean;
  full_reference?: string | null;
  amount?: number | null;
  currency?: string | null;
  date?: string | null;
  bank?: string | null;
  phone?: string | null;
  /** Cuenta o teléfono ORIGEN tal cual aparece (suele venir enmascarado). */
  origin?: string | null;
  /** Qué tipo de origen se leyó: 'account' (cuenta origen) | 'phone' (celular origen). */
  origin_type?: 'account' | 'phone' | null;
  confidence?: number | null;
}

export interface ExtractOptions {
  template: string;
  mimeType: string;
}

export interface OcrProviderResult {
  raw: RawExtraction;
  /** Metadatos del proveedor (tokens, etc.) para logging; no se devuelve al cliente. */
  usage?: Record<string, unknown>;
}

/**
 * Contrato agnóstico de proveedor. Implementaciones: GeminiVisionProvider (hoy),
 * ClaudeVisionProvider / TesseractProvider (fases siguientes).
 */
export interface OcrProvider {
  readonly name: string;
  readonly model: string;
  extract(image: Buffer, opts: ExtractOptions): Promise<OcrProviderResult>;
}

export const OCR_PROVIDER = Symbol('OCR_PROVIDER');

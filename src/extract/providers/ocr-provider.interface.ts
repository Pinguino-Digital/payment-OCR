/**
 * Tipo de origen leído del comprobante:
 * - 'account': cuenta bancaria origen.
 * - 'phone': celular/teléfono origen.
 * - 'name': nombre de quien paga (fallback cuando no hay cuenta ni teléfono, ej. Provincial).
 */
export type OriginType = 'account' | 'phone' | 'name' | null;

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
  /**
   * Fecha tal cual aparece en el comprobante (ej. "01/10/2026"), sin reinterpretar.
   * El servidor la parsea con el DÍA primero (ver venezuela-date.ts) y es la ÚNICA fuente
   * del `date` de la respuesta: `date` (abajo) es la conversión del modelo, que tiende a
   * leer la fecha en formato americano, y queda solo en `raw` para depurar.
   */
  date_text?: string | null;
  bank?: string | null;
  phone?: string | null;
  /**
   * ORIGEN del pago (quién paga) tal cual aparece: cuenta o teléfono (suele venir
   * enmascarado), o el nombre del emisor si no hay cuenta/teléfono. Ver origin_type.
   */
  origin?: string | null;
  /** Cómo interpretar `origin`: 'account' | 'phone' | 'name'. */
  origin_type?: OriginType;
  /**
   * Banco emisor/origen de los fondos tal cual aparece ("Banco Emisor", "Banco Origen
   * de los Fondos"). Distinto de `bank`; alimenta `bancoOrigen` en conciliación.
   */
  origin_bank?: string | null;
  /**
   * Cédula/documento del ORDENANTE (quién paga), en la sección origen del
   * comprobante, tal cual aparece (ej. "V-20923864"). NUNCA la del destino/
   * receptor. Ancla de identidad para billeteras (Ubii) que "prestan" el pago
   * móvil y muestran un teléfono/cuenta de origen que varía entre pagos.
   */
  origin_cedula?: string | null;
  /** true si la transacción se hizo desde la billetera Ubii. */
  is_ubii?: boolean | null;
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

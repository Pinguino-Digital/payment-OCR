export interface AppConfig {
  port: number;
  ocr: {
    provider: string;
    model: string;
    geminiApiKey: string | undefined;
    timeoutMs: number;
    /** Intentos totales por request ante errores transitorios (timeout/429/5xx). 1 = sin reintento. */
    maxAttempts: number;
    /** Backoff base (ms) entre reintentos; crece linealmente por intento. */
    retryBackoffMs: number;
    /** Solo modelos Gemini 3 (ej. gemini-flash-latest): 'low' | 'high'. Vacío = default del modelo. */
    thinkingLevel: string | undefined;
    /** Antigüedad máxima (días) de la fecha del comprobante; futura o más vieja → null. 0 = sin chequeo. */
    dateMaxAgeDays: number;
  };
  apiKey: string | undefined;
  image: {
    maxMb: number;
    maxEdgePx: number;
  };
}

export default (): AppConfig => ({
  port: parseInt(process.env.PORT || '3000', 10),
  ocr: {
    provider: process.env.OCR_PROVIDER || 'gemini',
    model: process.env.OCR_MODEL || 'gemini-flash-lite-latest',
    geminiApiKey: process.env.GEMINI_API_KEY,
    timeoutMs: parseInt(process.env.OCR_TIMEOUT_MS || '30000', 10),
    maxAttempts: parseInt(process.env.OCR_MAX_ATTEMPTS || '2', 10),
    retryBackoffMs: parseInt(process.env.OCR_RETRY_BACKOFF_MS || '400', 10),
    thinkingLevel: process.env.OCR_THINKING_LEVEL || undefined,
    dateMaxAgeDays: parseInt(process.env.OCR_DATE_MAX_AGE_DAYS || '30', 10),
  },
  apiKey: process.env.API_KEY,
  image: {
    maxMb: parseInt(process.env.MAX_IMAGE_MB || '10', 10),
    maxEdgePx: parseInt(process.env.IMAGE_MAX_EDGE_PX || '1500', 10),
  },
});

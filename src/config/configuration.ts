export interface AppConfig {
  port: number;
  ocr: {
    provider: string;
    model: string;
    geminiApiKey: string | undefined;
    timeoutMs: number;
    /** Solo modelos Gemini 3 (ej. gemini-flash-latest): 'low' | 'high'. Vacío = default del modelo. */
    thinkingLevel: string | undefined;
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
    thinkingLevel: process.env.OCR_THINKING_LEVEL || undefined,
  },
  apiKey: process.env.API_KEY,
  image: {
    maxMb: parseInt(process.env.MAX_IMAGE_MB || '10', 10),
    maxEdgePx: parseInt(process.env.IMAGE_MAX_EDGE_PX || '1500', 10),
  },
});

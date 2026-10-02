import {
  GatewayTimeoutException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI, Type, type ThinkingLevel } from '@google/genai';
import { PromptRegistry } from '../prompt/prompt.registry';
import type {
  ExtractOptions,
  OcrProvider,
  OcrProviderResult,
  RawExtraction,
} from './ocr-provider.interface';
import type { Template } from '../dto/extract-query.dto';

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    legible: { type: Type.BOOLEAN },
    full_reference: { type: Type.STRING, nullable: true },
    amount: { type: Type.NUMBER, nullable: true },
    currency: { type: Type.STRING, nullable: true },
    date: { type: Type.STRING, nullable: true },
    date_text: { type: Type.STRING, nullable: true },
    bank: { type: Type.STRING, nullable: true },
    phone: { type: Type.STRING, nullable: true },
    origin: { type: Type.STRING, nullable: true },
    origin_type: { type: Type.STRING, nullable: true, enum: ['account', 'phone', 'name'] },
    origin_bank: { type: Type.STRING, nullable: true },
    origin_cedula: { type: Type.STRING, nullable: true },
    is_ubii: { type: Type.BOOLEAN, nullable: true },
    confidence: { type: Type.NUMBER, nullable: true },
  },
  required: ['legible'],
};

@Injectable()
export class GeminiVisionProvider implements OcrProvider, OnModuleInit {
  readonly name = 'gemini';
  readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly retryBackoffMs: number;
  private readonly thinkingLevel?: string;
  private readonly logger = new Logger(GeminiVisionProvider.name);
  private client: GoogleGenAI | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prompts: PromptRegistry,
  ) {
    this.model = this.config.get<string>('ocr.model') ?? 'gemini-flash-lite-latest';
    this.timeoutMs = this.config.get<number>('ocr.timeoutMs') ?? 30000;
    // Al menos 1 intento; sin reintento si se configura <= 1.
    this.maxAttempts = Math.max(1, this.config.get<number>('ocr.maxAttempts') ?? 2);
    this.retryBackoffMs = this.config.get<number>('ocr.retryBackoffMs') ?? 400;
    this.thinkingLevel = this.config.get<string>('ocr.thinkingLevel');
  }

  onModuleInit() {
    const apiKey = this.config.get<string>('ocr.geminiApiKey');
    if (!apiKey) {
      this.logger.warn(
        'GEMINI_API_KEY no está seteada — /v1/extract fallará hasta configurarla.',
      );
      return;
    }
    // httpOptions.timeout es un tope blando (el SDK reintenta timeouts); el
    // AbortSignal de abajo es el tope DURO que evita cuelgues indefinidos.
    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: this.timeoutMs },
    });
  }

  async extract(image: Buffer, opts: ExtractOptions): Promise<OcrProviderResult> {
    if (!this.client) {
      throw new ServiceUnavailableException('GEMINI_API_KEY no configurada');
    }

    const prompt = this.prompts.get(opts.template as Template);

    // Reintenta SOLO errores transitorios (timeout/429/5xx). Cada intento lleva su
    // propio AbortSignal para que el tope duro aplique por intento, no acumulado.
    let lastErr: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const res = await this.callModel(image, opts, prompt);
        return this.parse(res);
      } catch (err) {
        lastErr = err;
        const kind = this.classify(err);
        const canRetry = kind.retryable && attempt < this.maxAttempts;
        this.logger.warn(
          `Gemini intento ${attempt}/${this.maxAttempts} falló (${kind.reason})` +
            (canRetry ? ' — reintentando' : ''),
        );
        if (!canRetry) break;
        await delay(this.retryBackoffMs * attempt);
      }
    }

    // Se agotaron los intentos (o error no reintentable): mapear a la excepción HTTP.
    const kind = this.classify(lastErr);
    if (kind.reason === 'timeout') {
      throw new GatewayTimeoutException(
        `El proveedor OCR (${this.model}) no respondió en ${this.timeoutMs} ms`,
      );
    }
    const msg = (lastErr as { message?: string })?.message ?? lastErr;
    this.logger.error(`Error del proveedor Gemini: ${msg}`);
    throw new ServiceUnavailableException('Fallo al llamar al proveedor OCR');
  }

  /** Una llamada al modelo, con AbortSignal fresco (tope duro por intento). */
  private callModel(image: Buffer, opts: ExtractOptions, prompt: string) {
    return this.client!.models.generateContent({
      model: this.model,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: opts.mimeType, data: image.toString('base64') } },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0,
        // Modelos Gemini 3 razonan por defecto (lento/caro para OCR). 'low' lo reduce.
        ...(this.thinkingLevel
          ? { thinkingConfig: { thinkingLevel: this.thinkingLevel as ThinkingLevel } }
          : {}),
        // Tope duro por intento: cancela la request si se pasa del límite.
        abortSignal: AbortSignal.timeout(this.timeoutMs),
      },
    });
  }

  /** Valida y parsea la respuesta del modelo a RawExtraction. */
  private parse(res: {
    text?: string;
    usageMetadata?: unknown;
  }): OcrProviderResult {
    const text = res.text;
    if (!text) {
      throw new ServiceUnavailableException('Respuesta vacía del modelo Gemini');
    }
    let raw: RawExtraction;
    try {
      raw = JSON.parse(text) as RawExtraction;
    } catch {
      this.logger.error(`No se pudo parsear JSON de Gemini: ${text.slice(0, 200)}`);
      throw new ServiceUnavailableException('Respuesta no-JSON del modelo Gemini');
    }
    return { raw, usage: res.usageMetadata as Record<string, unknown> | undefined };
  }

  /**
   * Clasifica un error de la llamada: si es transitorio (timeout/429/5xx) es
   * reintentable; 4xx (400/401/403) no. `reason='timeout'` se mapea a 504.
   */
  private classify(err: unknown): { retryable: boolean; reason: string } {
    const e = err as { name?: string; status?: number; code?: number; message?: string };
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      return { retryable: true, reason: 'timeout' };
    }
    const status = httpStatusOf(e);
    if (status === 429 || (status >= 500 && status <= 599)) {
      return { retryable: true, reason: `http ${status}` };
    }
    if (status > 0) return { retryable: false, reason: `http ${status}` };
    return { retryable: false, reason: e?.name ?? 'error' };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extrae el HTTP status de un error del SDK de Gemini. Los ApiError traen `.status`
 * (número); como respaldo, se busca `"code": <n>` en el mensaje (el SDK a veces
 * serializa `{"error":{"code":504,...}}`). Devuelve 0 si no se puede determinar.
 */
function httpStatusOf(e: {
  status?: number;
  code?: number;
  message?: string;
}): number {
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.code === 'number') return e.code;
  const m = e?.message?.match(/"code"\s*:\s*(\d{3})/) ?? e?.message?.match(/\b(\d{3})\b/);
  return m ? parseInt(m[1], 10) : 0;
}

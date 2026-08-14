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
    bank: { type: Type.STRING, nullable: true },
    phone: { type: Type.STRING, nullable: true },
    origin: { type: Type.STRING, nullable: true },
    origin_type: { type: Type.STRING, nullable: true, enum: ['account', 'phone', 'name'] },
    origin_bank: { type: Type.STRING, nullable: true },
    confidence: { type: Type.NUMBER, nullable: true },
  },
  required: ['legible'],
};

@Injectable()
export class GeminiVisionProvider implements OcrProvider, OnModuleInit {
  readonly name = 'gemini';
  readonly model: string;
  private readonly timeoutMs: number;
  private readonly thinkingLevel?: string;
  private readonly logger = new Logger(GeminiVisionProvider.name);
  private client: GoogleGenAI | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prompts: PromptRegistry,
  ) {
    this.model = this.config.get<string>('ocr.model') ?? 'gemini-flash-lite-latest';
    this.timeoutMs = this.config.get<number>('ocr.timeoutMs') ?? 30000;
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

    let res;
    try {
      res = await this.client.models.generateContent({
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
          // Tope duro: cancela la request (y sus reintentos) si se pasa del límite.
          abortSignal: AbortSignal.timeout(this.timeoutMs),
        },
      });
    } catch (err) {
      const e = err as { name?: string; message?: string };
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
        throw new GatewayTimeoutException(
          `El proveedor OCR (${this.model}) no respondió en ${this.timeoutMs} ms`,
        );
      }
      this.logger.error(`Error del proveedor Gemini: ${e?.message ?? err}`);
      throw new ServiceUnavailableException('Fallo al llamar al proveedor OCR');
    }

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
}

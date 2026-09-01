import {
  Inject,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ImageService } from './image.service';
import { bankCodeFromName } from './banks/venezuela-banks';
import {
  OCR_PROVIDER,
  type OcrProvider,
  type RawExtraction,
} from './providers/ocr-provider.interface';
import type { ExtractionDto } from './dto/extraction.dto';
import type { Template } from './dto/extract-query.dto';

export interface ExtractParams {
  template: Template;
  refDigits: number;
  mimeType: string;
}

@Injectable()
export class ExtractService {
  private readonly logger = new Logger(ExtractService.name);

  constructor(
    private readonly images: ImageService,
    @Inject(OCR_PROVIDER) private readonly provider: OcrProvider,
  ) {}

  async extract(file: Buffer, params: ExtractParams): Promise<ExtractionDto> {
    const image = await this.images.normalize(file);

    const started = Date.now();
    const { raw, usage } = await this.provider.extract(image.buffer, {
      template: params.template,
      mimeType: image.mimeType,
    });
    this.logger.log(
      `provider=${this.provider.name} model=${this.provider.model} ` +
        `template=${params.template} ms=${Date.now() - started} ` +
        `legible=${raw.legible} usage=${JSON.stringify(usage ?? {})}`,
    );

    const dto = this.normalize(raw, params.refDigits);

    if (!dto.legible) {
      // 422: ilegible ⇒ el cliente cae a su red de seguridad (input manual).
      throw new UnprocessableEntityException(dto);
    }
    return dto;
  }

  private normalize(raw: RawExtraction, refDigits: number): ExtractionDto {
    const fullDigits = (raw.full_reference ?? '').replace(/\D/g, '');
    const reference =
      fullDigits.length >= refDigits ? fullDigits.slice(-refDigits) : null;

    const legible =
      raw.legible === true &&
      reference !== null &&
      new RegExp(`^\\d{${refDigits}}$`).test(reference);

    return {
      legible,
      reference: legible ? reference : null,
      full_reference: fullDigits || null,
      amount: raw.amount ?? null,
      currency: raw.currency ?? null,
      date: raw.date ?? null,
      bank: raw.bank ?? null,
      bank_code: bankCodeFromName(raw.bank) ?? bankCodeFromName(raw.origin_bank),
      phone: raw.phone ?? null,
      origin: raw.origin ?? null,
      origin_type: raw.origin_type ?? null,
      origin_bank: raw.origin_bank ?? null,
      origin_cedula: raw.origin_cedula ?? null,
      is_ubii: raw.is_ubii === true,
      confidence: raw.confidence ?? null,
      provider: this.provider.name,
      model: this.provider.model,
      raw,
    };
  }
}

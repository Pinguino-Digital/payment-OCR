import { Module } from '@nestjs/common';
import { ExtractController } from './extract.controller';
import { ExtractService } from './extract.service';
import { ImageService } from './image.service';
import { PromptRegistry } from './prompt/prompt.registry';
import { GeminiVisionProvider } from './providers/gemini.provider';
import { OCR_PROVIDER } from './providers/ocr-provider.interface';

@Module({
  controllers: [ExtractController],
  providers: [
    ExtractService,
    ImageService,
    PromptRegistry,
    GeminiVisionProvider,
    // MVP: único proveedor. Para agregar Claude/Tesseract, cambiar esta factory
    // a un switch por config('ocr.provider').
    { provide: OCR_PROVIDER, useExisting: GeminiVisionProvider },
  ],
})
export class ExtractModule {}

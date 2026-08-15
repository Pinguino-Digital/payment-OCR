import {
  Controller,
  Get,
  Inject,
  MaxFileSizeValidator,
  ParseFilePipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiKeyGuard } from '../common/guards/api-key.guard';
import { ExtractService } from './extract.service';
import { ExtractQueryDto } from './dto/extract-query.dto';
import { ExtractionDto } from './dto/extraction.dto';
import { OCR_PROVIDER, type OcrProvider } from './providers/ocr-provider.interface';

const MAX_IMAGE_BYTES =
  parseInt(process.env.MAX_IMAGE_MB || '10', 10) * 1024 * 1024;

@ApiTags('extract')
@Controller()
export class ExtractController {
  constructor(
    private readonly extractService: ExtractService,
    @Inject(OCR_PROVIDER) private readonly provider: OcrProvider,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Estado del servicio y proveedor OCR activo.' })
  @ApiOkResponse({
    schema: {
      example: { status: 'ok', provider: 'gemini', model: 'gemini-2.5-flash-lite' },
    },
  })
  health() {
    return {
      status: 'ok',
      provider: this.provider.name,
      model: this.provider.model,
    };
  }

  @Post('extract')
  @UseGuards(ApiKeyGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiSecurity('api-key')
  @ApiOperation({
    summary: 'Extrae datos estructurados de la imagen de un comprobante de pago.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Imagen del comprobante (jpeg, png, webp o gif).',
        },
      },
    },
  })
  @ApiOkResponse({ type: ExtractionDto, description: 'Comprobante legible.' })
  @ApiUnprocessableEntityResponse({
    type: ExtractionDto,
    description: 'Comprobante ilegible (`legible:false`). El cliente cae a su input manual.',
  })
  extract(
    @UploadedFile(
      new ParseFilePipe({
        // Solo validamos el tamaño aquí. NO usamos FileTypeValidator: en NestJS 11
        // valida por magic-numbers del contenido real, y rechazaba (400) los
        // screenshots del BDV nuevo que Android entrega como HEIC/HEIF/AVIF aun
        // etiquetados image/jpeg — la causa #1 de "No pudimos procesar el
        // comprobante". El árbitro real del formato es ImageService.normalize():
        // sharp (con libheif) decodifica jpeg/png/webp/gif/avif/heic/heif y
        // re-encoda a JPEG antes de Gemini, y lanza 400 solo si la imagen es
        // genuinamente ilegible/corrupta.
        validators: [new MaxFileSizeValidator({ maxSize: MAX_IMAGE_BYTES })],
      }),
    )
    file: Express.Multer.File,
    @Query() query: ExtractQueryDto,
  ): Promise<ExtractionDto> {
    return this.extractService.extract(file.buffer, {
      template: query.template,
      refDigits: query.refDigits,
      mimeType: file.mimetype,
    });
  }
}

import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import convert from 'heic-convert';

export interface NormalizedImage {
  buffer: Buffer;
  mimeType: string;
}

/**
 * Normaliza la imagen antes de mandarla al LLM: auto-rota por EXIF, reescala el
 * borde largo a IMAGE_MAX_EDGE_PX y re-encoda a JPEG. Baja tokens/latencia/costo
 * sin perder legibilidad de los dígitos de la referencia.
 */
@Injectable()
export class ImageService {
  private readonly logger = new Logger(ImageService.name);
  private readonly maxEdge: number;

  constructor(config: ConfigService) {
    this.maxEdge = config.get<number>('image.maxEdgePx') ?? 1500;
  }

  async normalize(input: Buffer): Promise<NormalizedImage> {
    try {
      return await this.toJpeg(input);
    } catch {
      // toJpeg ya usa failOn:'none', así que un JPEG truncado (la causa real más
      // común: subidas incompletas desde el móvil) NO llega aquí — se recupera la
      // porción válida. Solo caemos aquí si sharp no pudo decodificar en absoluto,
      // p.ej. un HEIC/HEVC real: el sharp prebuilt trae libheif con AV1 (AVIF)
      // pero SIN libde265 (HEVC decode). heic-convert decodifica HEVC en WASM;
      // lo pasamos a JPEG y reintentamos el pipeline. Best-effort.
      try {
        const jpeg = await convert({
          buffer: input,
          format: 'JPEG',
          quality: 0.92,
        });
        this.logger.log('normalize: decodificado vía heic-convert (HEIC/HEVC)');
        return await this.toJpeg(Buffer.from(jpeg));
      } catch {
        throw new BadRequestException(
          'La imagen no se pudo procesar (¿archivo corrupto?)',
        );
      }
    }
  }

  /**
   * Auto-rota, reescala el borde largo a maxEdge y re-encoda a JPEG.
   * failOn:'none' hace que libvips tolere JPEGs truncados/corruptos y decodifique
   * la parte válida (la referencia va en la mitad superior, que sobrevive al
   * corte) en vez de tirar "premature end of JPEG image" → 400. Era la causa #1
   * de "No pudimos procesar el comprobante": subidas incompletas desde el móvil.
   */
  private async toJpeg(input: Buffer): Promise<NormalizedImage> {
    const buffer = await sharp(input, { failOn: 'none' })
      .rotate()
      .resize({
        width: this.maxEdge,
        height: this.maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80 })
      .toBuffer();
    return { buffer, mimeType: 'image/jpeg' };
  }
}

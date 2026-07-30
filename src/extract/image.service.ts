import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';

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
  private readonly maxEdge: number;

  constructor(config: ConfigService) {
    this.maxEdge = config.get<number>('image.maxEdgePx') ?? 1500;
  }

  async normalize(input: Buffer): Promise<NormalizedImage> {
    try {
      const buffer = await sharp(input)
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
    } catch {
      throw new BadRequestException('La imagen no se pudo procesar (¿archivo corrupto?)');
    }
  }
}

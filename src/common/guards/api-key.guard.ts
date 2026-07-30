import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';

/**
 * Auth obligatoria por header x-api-key. La presencia de API_KEY se valida al
 * arrancar (ver main.ts), así que aquí siempre hay una clave esperada; si por
 * lo que sea faltara, se deniega (nunca se abre el endpoint).
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('apiKey');
    const req = context.switchToHttp().getRequest<Request>();
    const provided = req.headers['x-api-key'];

    if (!expected || typeof provided !== 'string' || !safeEqual(provided, expected)) {
      throw new UnauthorizedException('API key inválida o ausente');
    }
    return true;
  }
}

/** Comparación en tiempo constante para no filtrar la clave por timing. */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

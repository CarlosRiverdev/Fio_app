import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { Env } from '../../../config/env.validation.js';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth.guard.js';

const WINDOW_MS = 60_000;

/**
 * Rate limit en memoria por negocio (ventana fija de 1 min) para proteger la
 * factura del LLM. Va DESPUÉS de JwtAuthGuard. Es por instancia: con varias
 * réplicas, migrar a @nestjs/throttler con storage compartido (Redis).
 */
@Injectable()
export class VoiceAiRateLimitGuard implements CanActivate {
  private readonly limit: number;
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(config: ConfigService<Env, true>) {
    this.limit = config.get('VOICE_AI_RATE_LIMIT_PER_MINUTE', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const businessId = http.getRequest<AuthenticatedRequest>().user?.businessId;
    if (!businessId) return true; // sin tenant: @CurrentBusinessId() responde 403

    const now = Date.now();
    this.prune(now);
    const w = this.windows.get(businessId);
    if (!w || now - w.start >= WINDOW_MS) {
      this.windows.set(businessId, { start: now, count: 1 });
      return true;
    }
    if (w.count >= this.limit) {
      const retryAfterSec = Math.ceil((w.start + WINDOW_MS - now) / 1000);
      http.getResponse<Response>().setHeader('Retry-After', String(retryAfterSec));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Demasiadas solicitudes al asistente de voz. Intenta de nuevo en ${retryAfterSec} s o usa el formulario manual.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    w.count++;
    return true;
  }

  private prune(now: number): void {
    if (this.windows.size < 1000) return;
    for (const [key, w] of this.windows) {
      if (now - w.start >= WINDOW_MS) this.windows.delete(key);
    }
  }
}

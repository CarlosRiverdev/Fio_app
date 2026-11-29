import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { JwtPayload } from '../auth.service.js';

/** Request autenticado: `user` lo adjunta JwtAuthGuard. */
export interface AuthenticatedRequest extends Request {
  user: JwtPayload;
}

/**
 * Verifica el access token (Bearer) y adjunta el payload a `req.user`.
 * El `businessId` del token es la ÚNICA fuente del tenant: nunca se toma del body.
 * Un token con `businessId: null` (onboarding pendiente) es válido para rutas
 * de usuario (/auth/me, /business/onboarding); las rutas de negocio lo rechazan
 * con 403 a través de `@CurrentBusinessId()`.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Token de acceso requerido');
    }
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Token inválido o expirado');
    }
    const businessIdOk = payload?.businessId === null || typeof payload?.businessId === 'string';
    if (typeof payload?.sub !== 'string' || !businessIdOk) {
      throw new UnauthorizedException('Token inválido');
    }
    req.user = payload;
    return true;
  }
}

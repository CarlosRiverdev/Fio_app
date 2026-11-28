import { createParamDecorator, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { JwtPayload } from '../auth.service.js';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard.js';

/** Código estable para que el cliente redirija a /onboarding ante un 403. */
export const ONBOARDING_REQUIRED = 'ONBOARDING_REQUIRED';

/**
 * Inyecta el `businessId` del JWT (requiere JwtAuthGuard antes).
 * 401 sin usuario; 403 si el usuario aún no completó el onboarding.
 */
export const CurrentBusinessId = createParamDecorator((_: unknown, ctx: ExecutionContext): string =>
  resolveBusinessId(ctx.switchToHttp().getRequest<AuthenticatedRequest>().user),
);

export function resolveBusinessId(user: JwtPayload | undefined): string {
  if (!user?.sub) throw new UnauthorizedException('Negocio no identificado');
  if (!user.businessId) {
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: ONBOARDING_REQUIRED,
      message: 'Completa el registro de tu negocio para continuar',
    });
  }
  return user.businessId;
}

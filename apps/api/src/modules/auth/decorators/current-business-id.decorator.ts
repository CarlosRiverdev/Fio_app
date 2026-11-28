import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard.js';

/** Inyecta el `businessId` del JWT (requiere JwtAuthGuard antes). */
export const CurrentBusinessId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const businessId = ctx.switchToHttp().getRequest<AuthenticatedRequest>().user?.businessId;
  if (!businessId) throw new UnauthorizedException('Negocio no identificado');
  return businessId;
});

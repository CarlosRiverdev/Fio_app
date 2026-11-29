import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard.js';

/** Inyecta el `sub` (userId) del JWT (requiere JwtAuthGuard antes). */
export const CurrentUserId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const sub = ctx.switchToHttp().getRequest<AuthenticatedRequest>().user?.sub;
  if (!sub) throw new UnauthorizedException('Usuario no identificado');
  return sub;
});

import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.validation.js';

/**
 * Oculta POST /auth/dev-login (404) salvo NODE_ENV !== production y
 * AUTH_DEV_LOGIN_ENABLED=true. Es guard (no lógica del handler) para que
 * responda 404 antes de validar el body.
 */
@Injectable()
export class DevLoginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(): boolean {
    const enabled =
      this.config.get('NODE_ENV', { infer: true }) !== 'production' &&
      this.config.get('AUTH_DEV_LOGIN_ENABLED', { infer: true }) === true;
    if (!enabled) throw new NotFoundException();
    return true;
  }
}

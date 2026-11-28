import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { AUTH_PLATFORMS, type AuthPlatform } from '@fio/shared';
import type { Env } from '../../../config/env.validation.js';

/** Vigencia máxima del `state` (tiempo para elegir cuenta en Google). */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface OAuthStatePayload {
  /** Plataforma de origen: decide el destino del redirect final. */
  platform: AuthPlatform;
  /** Nonce también guardado en cookie HttpOnly: liga el `state` al navegador (CSRF). */
  nonce: string;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/**
 * `state` de OAuth firmado con HMAC-SHA256: `base64url(json).base64url(mac)`.
 * La clave se deriva (HKDF) de ENCRYPTION_KEY con un contexto propio, así no
 * se reutiliza el mismo material criptográfico para dos propósitos.
 */
@Injectable()
export class OAuthStateService {
  private readonly key: Buffer;

  constructor(config: ConfigService<Env, true>) {
    const ikm = Buffer.from(config.get('ENCRYPTION_KEY', { infer: true }), 'base64');
    this.key = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), 'fio-oauth-state-v1', 32));
  }

  newNonce(): string {
    return randomBytes(24).toString('base64url');
  }

  sign(payload: OAuthStatePayload, now = Date.now()): string {
    const body = b64url(JSON.stringify({ p: payload.platform, n: payload.nonce, iat: now }));
    return `${body}.${this.mac(body)}`;
  }

  /** Lanza 400 si el `state` fue alterado, expiró o no corresponde al nonce de la cookie. */
  verify(state: unknown, cookieNonce: string | undefined, now = Date.now()): OAuthStatePayload {
    if (typeof state !== 'string' || state.length > 1024) throw this.invalid();
    const [body, mac, extra] = state.split('.');
    if (!body || !mac || extra !== undefined) throw this.invalid();
    if (!safeEqual(mac, this.mac(body))) throw this.invalid();

    let parsed: { p?: unknown; n?: unknown; iat?: unknown };
    try {
      parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      throw this.invalid();
    }
    const { p, n, iat } = parsed;
    if (
      typeof p !== 'string' ||
      !(AUTH_PLATFORMS as readonly string[]).includes(p) ||
      typeof n !== 'string' ||
      typeof iat !== 'number'
    ) {
      throw this.invalid();
    }
    if (now - iat > OAUTH_STATE_TTL_MS || iat - now > 60_000) {
      throw new BadRequestException('La sesión de inicio con Google expiró, vuelve a intentarlo');
    }
    if (!cookieNonce || !safeEqual(n, cookieNonce)) throw this.invalid();
    return { platform: p as AuthPlatform, nonce: n };
  }

  private mac(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }

  private invalid(): BadRequestException {
    return new BadRequestException('Parámetro state inválido');
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

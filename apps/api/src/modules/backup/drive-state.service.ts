import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Env } from '../../config/env.validation.js';

export const DRIVE_STATE_TTL_MS = 10 * 60 * 1000;

export interface DriveStatePayload {
  businessId: string;
  userId: string;
  platform: 'web' | 'android';
}

const b64url = (s: string) => Buffer.from(s).toString('base64url');

/**
 * `state` del OAuth de Drive: `base64url(json).hmac`. El callback llega SIN JWT
 * (es una redirección de Google), así que el negocio destino viaja firmado en el
 * state (HMAC-SHA256, clave HKDF propia derivada de ENCRYPTION_KEY), expira en
 * 10 minutos y es de un solo uso (nonce consumido en memoria).
 */
@Injectable()
export class DriveStateService {
  private readonly key: Buffer;
  private readonly used = new Map<string, number>();

  constructor(config: ConfigService<Env, true>) {
    const ikm = Buffer.from(config.get('ENCRYPTION_KEY', { infer: true }), 'base64');
    this.key = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), 'fio-drive-state-v1', 32));
  }

  sign(p: DriveStatePayload, now = Date.now()): string {
    const body = b64url(JSON.stringify({ b: p.businessId, u: p.userId, p: p.platform, n: randomBytes(12).toString('base64url'), iat: now }));
    return `${body}.${this.mac(body)}`;
  }

  /** Lanza 400 si fue alterado, expiró o ya se usó. */
  verify(state: unknown, now = Date.now()): DriveStatePayload {
    if (typeof state !== 'string' || state.length > 1024) throw invalid();
    const [body, mac, extra] = state.split('.');
    if (!body || !mac || extra !== undefined) throw invalid();
    const expected = Buffer.from(this.mac(body));
    const got = Buffer.from(mac);
    if (expected.length !== got.length || !timingSafeEqual(expected, got)) throw invalid();
    let v: { b?: unknown; u?: unknown; p?: unknown; n?: unknown; iat?: unknown };
    try {
      v = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      throw invalid();
    }
    if (typeof v.b !== 'string' || typeof v.u !== 'string' || (v.p !== 'web' && v.p !== 'android') || typeof v.n !== 'string' || typeof v.iat !== 'number') {
      throw invalid();
    }
    if (now - v.iat > DRIVE_STATE_TTL_MS || v.iat - now > 60_000) throw new BadRequestException('La conexión con Google Drive expiró, vuelve a intentarlo');
    this.gc(now);
    if (this.used.has(v.n)) throw invalid();
    this.used.set(v.n, v.iat + DRIVE_STATE_TTL_MS);
    return { businessId: v.b, userId: v.u, platform: v.p };
  }

  private gc(now: number) {
    for (const [n, exp] of this.used) if (exp < now) this.used.delete(n);
  }

  private mac(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}

function invalid() {
  return new BadRequestException('Parámetro state inválido');
}

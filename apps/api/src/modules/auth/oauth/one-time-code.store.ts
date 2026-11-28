import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { ONE_TIME_CODE_TTL_SECONDS } from '@fio/shared';

interface Entry {
  userId: string;
  expiresAt: number;
}

/**
 * Códigos de un solo uso (TTL 60 s) que viajan en la URL del redirect en lugar
 * de los JWT. Se guardan en memoria del proceso: suficiente para una sola
 * instancia de la API. Si se escala horizontalmente, mover a Redis/BD.
 */
@Injectable()
export class OneTimeCodeStore {
  private readonly codes = new Map<string, Entry>();
  private readonly ttlMs = ONE_TIME_CODE_TTL_SECONDS * 1000;

  issue(userId: string, now = Date.now()): string {
    this.sweep(now);
    const code = randomBytes(32).toString('base64url');
    this.codes.set(code, { userId, expiresAt: now + this.ttlMs });
    return code;
  }

  /** Devuelve el userId y SIEMPRE invalida el código (aunque haya expirado). */
  consume(code: string, now = Date.now()): string | null {
    const entry = this.codes.get(code);
    if (!entry) return null;
    this.codes.delete(code);
    return entry.expiresAt > now ? entry.userId : null;
  }

  private sweep(now: number): void {
    for (const [code, entry] of this.codes) {
      if (entry.expiresAt <= now) this.codes.delete(code);
    }
  }
}

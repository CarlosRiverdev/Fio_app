import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.validation.js';
import { OAUTH_STATE_TTL_MS, OAuthStateService } from './oauth-state.service.js';

const config = {
  get: () => Buffer.alloc(32, 7).toString('base64'),
} as unknown as ConfigService<Env, true>;

describe('OAuthStateService (CSRF del flujo Google)', () => {
  const svc = new OAuthStateService(config);
  const nonce = svc.newNonce();
  const now = 1_800_000_000_000;

  it('acepta un state íntegro con el nonce de la cookie y recuerda la plataforma', () => {
    const state = svc.sign({ platform: 'android', nonce }, now);
    expect(svc.verify(state, nonce, now + 1000)).toEqual({ platform: 'android', nonce });
  });

  it.each([
    ['ausente', undefined],
    ['sin firma', 'abc'],
    ['basura', 'abc.def'],
    ['con segmentos extra', 'a.b.c'],
  ])('rechaza con 400 un state %s', (_, state) => {
    expect(() => svc.verify(state, nonce, now)).toThrow(BadRequestException);
  });

  it('rechaza con 400 un state cuyo payload fue alterado (p. ej. web -> android)', () => {
    const [, mac] = svc.sign({ platform: 'web', nonce }, now).split('.');
    const forgedBody = Buffer.from(JSON.stringify({ p: 'android', n: nonce, iat: now })).toString('base64url');
    expect(() => svc.verify(`${forgedBody}.${mac}`, nonce, now)).toThrow(BadRequestException);
  });

  it('rechaza con 400 un state con la firma alterada', () => {
    const state = svc.sign({ platform: 'web', nonce }, now);
    const tampered = state.slice(0, -2) + (state.endsWith('AA') ? 'BB' : 'AA');
    expect(() => svc.verify(tampered, nonce, now)).toThrow(BadRequestException);
  });

  it('rechaza con 400 si falta la cookie o el nonce no coincide (state robado/inyectado)', () => {
    const state = svc.sign({ platform: 'web', nonce }, now);
    expect(() => svc.verify(state, undefined, now)).toThrow(BadRequestException);
    expect(() => svc.verify(state, svc.newNonce(), now)).toThrow(BadRequestException);
  });

  it('rechaza con 400 un state firmado con otra clave', () => {
    const other = new OAuthStateService({ get: () => Buffer.alloc(32, 9).toString('base64') } as never);
    expect(() => svc.verify(other.sign({ platform: 'web', nonce }, now), nonce, now)).toThrow(BadRequestException);
  });

  it('rechaza con 400 un state expirado', () => {
    const state = svc.sign({ platform: 'web', nonce }, now);
    expect(() => svc.verify(state, nonce, now + OAUTH_STATE_TTL_MS + 1)).toThrow(BadRequestException);
  });
});

describe('normalizeApiBaseUrl (VITE_API_URL del frontend)', () => {
  it.each([
    ['https://fio-app.onrender.com', 'https://fio-app.onrender.com/api'],
    ['https://fio-app.onrender.com/', 'https://fio-app.onrender.com/api'],
    ['https://fio-app.onrender.com/api', 'https://fio-app.onrender.com/api'],
    ['https://fio-app.onrender.com/api/', 'https://fio-app.onrender.com/api'],
    ['  http://localhost:3000/api  ', 'http://localhost:3000/api'],
  ])('%s -> %s (nunca falta ni se duplica /api)', async (raw, expected) => {
    const { normalizeApiBaseUrl } = await import('@fio/shared');
    expect(normalizeApiBaseUrl(raw)).toBe(expected);
  });
});

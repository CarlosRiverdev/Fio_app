import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { Env } from '../../config/env.validation.js';
import { AuthController, OAUTH_NONCE_COOKIE, readCookie } from './auth.controller.js';
import type { AuthService } from './auth.service.js';
import { DevLoginGuard } from './guards/dev-login.guard.js';
import type { GoogleOAuthClient } from './oauth/google-oauth.client.js';
import { OAuthStateService } from './oauth/oauth-state.service.js';
import { OneTimeCodeStore } from './oauth/one-time-code.store.js';

const ENV: Partial<Env> = {
  NODE_ENV: 'development',
  ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64'),
  FRONTEND_URL: 'http://localhost:5173/',
  ANDROID_AUTH_CALLBACK_URL: 'fioapp://auth/callback',
  AUTH_DEV_LOGIN_ENABLED: true,
};
const configFor = (env: Partial<Env>) =>
  ({ get: (k: keyof Env) => env[k] }) as unknown as ConfigService<Env, true>;

const SESSION = { accessToken: 'jwt.a.b', refreshToken: 'jwt.r.t', user: {}, business: null, needsOnboarding: true };

function setup() {
  const config = configFor(ENV);
  const state = new OAuthStateService(config);
  const codes = new OneTimeCodeStore();
  const google = {
    isConfigured: vi.fn(() => true),
    buildAuthUrl: vi.fn((s: string) => `https://accounts.google.com/o/oauth2/v2/auth?state=${s}`),
    getProfile: vi.fn().mockResolvedValue({ sub: 'g-1', email: 'a@b.com', emailVerified: true, name: 'Ana', picture: null }),
  };
  const auth = {
    upsertGoogleUser: vi.fn().mockResolvedValue({ id: 'user-1' }),
    issueSession: vi.fn().mockResolvedValue(SESSION),
  };
  const controller = new AuthController(
    auth as unknown as AuthService,
    google as unknown as GoogleOAuthClient,
    state,
    codes,
    config,
  );
  const res = () => ({ cookie: vi.fn(), clearCookie: vi.fn(), redirect: vi.fn() });
  const reqWithCookie = (nonce?: string) =>
    ({ headers: nonce ? { cookie: `x=1; ${OAUTH_NONCE_COOKIE}=${nonce}` } : {} }) as Request;
  return { controller, state, codes, google, auth, res, reqWithCookie };
}

describe('AuthController — Google OAuth', () => {
  it('GET /auth/google guarda el nonce en cookie HttpOnly y firma state con la plataforma', () => {
    const { controller, state, res } = setup();
    const r = res();
    controller.startGoogle('android', r as unknown as Response);
    const [name, nonce, opts] = r.cookie.mock.calls[0]!;
    expect(name).toBe(OAUTH_NONCE_COOKIE);
    expect(opts).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    const url = new URL(r.redirect.mock.calls[0]![1] as string);
    expect(state.verify(url.searchParams.get('state'), nonce as string).platform).toBe('android');
  });

  it('callback con state alterado responde 400 y no contacta a Google', async () => {
    const { controller, google, res, reqWithCookie } = setup();
    await expect(
      controller.googleCallback('forged.state', 'code', undefined, reqWithCookie('n'), res() as unknown as Response),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(google.getProfile).not.toHaveBeenCalled();
  });

  it.each([
    ['web', 'http://localhost:5173/auth/callback?code='],
    ['android', 'fioapp://auth/callback?code='],
  ] as const)('callback válido (%s) redirige con un código de un solo uso, nunca con JWT', async (platform, prefix) => {
    const { controller, state, codes, res, reqWithCookie } = setup();
    const nonce = state.newNonce();
    const r = res();
    await controller.googleCallback(state.sign({ platform, nonce }), 'g-code', undefined, reqWithCookie(nonce), r as unknown as Response);
    const location = r.redirect.mock.calls[0]![1] as string;
    expect(location.startsWith(prefix)).toBe(true);
    expect(location).not.toContain('jwt');
    expect(r.clearCookie).toHaveBeenCalledWith(OAUTH_NONCE_COOKIE, expect.anything());
    const code = new URL(location.replace('fioapp://', 'http://x/')).searchParams.get('code')!;
    expect(codes.consume(code)).toBe('user-1');
  });

  it('callback con error de Google (usuario canceló) redirige con error, sin código', async () => {
    const { controller, state, res, reqWithCookie } = setup();
    const nonce = state.newNonce();
    const r = res();
    await controller.googleCallback(state.sign({ platform: 'web', nonce }), undefined, 'access_denied', reqWithCookie(nonce), r as unknown as Response);
    expect(r.redirect.mock.calls[0]![1]).toBe('http://localhost:5173/auth/callback?error=access_denied');
  });
});

describe('AuthController — exchange-code', () => {
  it('canjea un código válido una sola vez; el reintento responde 401', async () => {
    const { controller, codes, auth } = setup();
    const code = codes.issue('user-1');
    await expect(controller.exchangeCode({ code })).resolves.toBe(SESSION);
    expect(auth.issueSession).toHaveBeenCalledWith('user-1');
    await expect(controller.exchangeCode({ code })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('responde 401 con un código expirado', async () => {
    vi.useFakeTimers();
    try {
      const { controller, codes } = setup();
      const code = codes.issue('user-1');
      vi.advanceTimersByTime(61_000);
      await expect(controller.exchangeCode({ code })).rejects.toBeInstanceOf(UnauthorizedException);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DevLoginGuard', () => {
  it('permite dev-login sólo fuera de producción y con AUTH_DEV_LOGIN_ENABLED=true', () => {
    expect(new DevLoginGuard(configFor(ENV)).canActivate()).toBe(true);
    expect(() => new DevLoginGuard(configFor({ ...ENV, AUTH_DEV_LOGIN_ENABLED: false })).canActivate()).toThrow(NotFoundException);
    expect(() => new DevLoginGuard(configFor({ ...ENV, NODE_ENV: 'production' })).canActivate()).toThrow(NotFoundException);
  });
});

describe('readCookie', () => {
  it('lee la cookie pedida entre varias', () => {
    expect(readCookie({ headers: { cookie: 'a=1; fio_oauth_nonce=xyz; b=2' } }, 'fio_oauth_nonce')).toBe('xyz');
    expect(readCookie({ headers: {} }, 'fio_oauth_nonce')).toBeUndefined();
  });
});

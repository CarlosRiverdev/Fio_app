import { describeGoogleError, isReconnectRequired } from './drive.provider.js';

/** Formas reales de GaxiosError que devuelve googleapis. */
const gaxios = (status: number, error: unknown, message = 'Request failed', errors?: Array<{ reason: string }>) =>
  Object.assign(new Error(message), { code: status, response: { status, data: { error } }, errors });

describe('isReconnectRequired', () => {
  it.each([
    ['refresh token revocado (invalid_grant)', gaxios(400, 'invalid_grant', 'invalid_grant')],
    ['401 sin credenciales válidas', gaxios(401, { status: 'UNAUTHENTICATED' })],
    ['403 scope insuficiente (desmarcó Drive)', gaxios(403, { status: 'PERMISSION_DENIED' }, 'Request had insufficient authentication scopes.')],
    ['403 insufficientPermissions', gaxios(403, { status: 'PERMISSION_DENIED' }, 'Insufficient Permission', [{ reason: 'insufficientPermissions' }])],
  ])('%s -> reconectar', (_, e) => {
    expect(isReconnectRequired(e)).toBe(true);
  });

  it.each([
    ['403 cuota / rate limit', gaxios(403, { status: 'PERMISSION_DENIED' }, 'User rate limit exceeded', [{ reason: 'userRateLimitExceeded' }])],
    ['404 carpeta borrada', gaxios(404, { status: 'NOT_FOUND' }, 'File not found')],
    ['500 Drive caído', gaxios(500, { status: 'INTERNAL' })],
    ['error de red', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })],
  ])('%s -> NO pide reconectar (reintento)', (_, e) => {
    expect(isReconnectRequired(e)).toBe(false);
  });
});

describe('describeGoogleError', () => {
  it('incluye estado y código de Google, nunca tokens del request', () => {
    const e = Object.assign(gaxios(400, 'invalid_grant', 'invalid_grant'), {
      config: { headers: { Authorization: 'Bearer ya29.secreto' }, data: 'refresh_token=1//secreto' },
    });
    const text = describeGoogleError(e);
    expect(text).toContain('HTTP 400');
    expect(text).toContain('invalid_grant');
    expect(text).not.toMatch(/secreto|ya29|refresh_token/);
  });
});

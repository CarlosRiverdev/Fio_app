import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import { google, type Auth } from 'googleapis';
import type { Env } from '../../config/env.validation.js';

/** Scope mínimo: sólo archivos creados por la propia app en el Drive del usuario. */
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
export const DRIVE_FOLDER_NAME = 'Fio App Backups';

/** Google rechazó el refresh token (revocado, expirado o de otra credencial): hay que reconectar. */
export class DriveAuthError extends Error {}

/** Google no respondió dentro de DRIVE_TIMEOUT_MS (no se reintenta en silencio). */
export class DriveTimeoutError extends Error {}

/** Tope por llamada a Google (token, carpeta, subida). Sin esto la petición podía quedar colgada. */
export const DRIVE_TIMEOUT_MS = 30_000;

/** Datos seguros para logs: estado HTTP y código de error de Google, nunca tokens ni cuerpos. */
export function describeGoogleError(e: unknown): string {
  const err = e as { code?: unknown; response?: { status?: number; data?: { error?: unknown } }; message?: string };
  const raw = err?.response?.status ?? err?.code;
  const status = typeof raw === 'number' || typeof raw === 'string' ? raw : null;
  const data = err?.response?.data?.error;
  const reason = typeof data === 'string' ? data : (data as { status?: string } | undefined)?.status;
  return [status !== null ? `HTTP ${status}` : null, reason ?? null, (err?.message ?? String(e)).slice(0, 200)].filter(Boolean).join(' · ');
}

/** Corta una promesa colgada (p. ej. refresco del token sin respuesta). */
async function withTimeout<T>(p: Promise<T>, label: string, ms = DRIVE_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DriveTimeoutError(`${label}: Google no respondió en ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([p, t]);
  } finally {
    clearTimeout(timer);
  }
}

export interface DriveUploadResult {
  id: string;
  sizeBytes: number;
}

/**
 * Puerto hacia Google Drive. El servicio de respaldo sólo depende de esta
 * interfaz, así los tests la reemplazan por un mock sin red.
 */
export interface DriveProvider {
  isConfigured(): boolean;
  buildAuthUrl(state: string): string;
  /** Canjea el `code` del callback; devuelve el refresh token, el email y si se concedió el scope de Drive. */
  exchangeCode(code: string): Promise<{ refreshToken: string | null; email: string | null; scopeGranted: boolean }>;
  /** Devuelve la carpeta de respaldos (reutiliza `knownFolderId` si sigue existiendo). */
  ensureFolder(refreshToken: string, knownFolderId: string | null): Promise<string>;
  upload(refreshToken: string, folderId: string, fileName: string, content: Buffer): Promise<DriveUploadResult>;
  /** Revoca el token en Google (best effort). */
  revoke(refreshToken: string): Promise<void>;
}

export const DRIVE_PROVIDER = Symbol('DRIVE_PROVIDER');

/** Callback efectivo: GOOGLE_DRIVE_REDIRECT_URI o <origen de GOOGLE_AUTH_REDIRECT_URI>/api/backup/google/callback. */
export function resolveDriveRedirectUri(env: { GOOGLE_DRIVE_REDIRECT_URI?: string; GOOGLE_AUTH_REDIRECT_URI: string }): string {
  return env.GOOGLE_DRIVE_REDIRECT_URI ?? new URL('/api/backup/google/callback', env.GOOGLE_AUTH_REDIRECT_URI).toString();
}

/**
 * Errores que sólo se arreglan reconectando: refresh token revocado/expirado
 * (invalid_grant), 401, o 403 por permisos insuficientes (el usuario desmarcó
 * "ver y administrar archivos de Drive" en la pantalla de consentimiento).
 */
export function isReconnectRequired(e: unknown): boolean {
  const err = e as {
    response?: { status?: number; data?: { error?: unknown } };
    errors?: Array<{ reason?: string }>;
    message?: string;
    code?: number | string;
  };
  const status = err?.response?.status ?? (typeof err?.code === 'number' ? err.code : Number(err?.code));
  const data = err?.response?.data?.error;
  const msg = err?.message ?? '';
  if (data === 'invalid_grant' || data === 'unauthorized_client') return true;
  if (/invalid_grant|unauthorized_client/i.test(msg)) return true;
  if (status === 401) return true;
  const scopeProblem =
    /insufficient (authentication scopes|permission)|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(msg) ||
    (err?.errors ?? []).some((x) => x.reason === 'insufficientPermissions');
  return status === 403 && scopeProblem;
}

/** Envuelve una llamada a Google: timeout + traducción a errores del dominio. */
async function call<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(fn(), label);
  } catch (e) {
    if (e instanceof DriveTimeoutError || e instanceof DriveAuthError) throw e;
    if (isReconnectRequired(e)) throw new DriveAuthError(`${label}: ${describeGoogleError(e)}`);
    throw e;
  }
}

/** Implementación real con googleapis (Drive API v3). */
@Injectable()
export class GoogleDriveProvider implements DriveProvider {
  constructor(private readonly config: ConfigService<Env, true>) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('GOOGLE_CLIENT_ID', { infer: true }) && this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }));
  }

  private client(): Auth.OAuth2Client {
    return new google.auth.OAuth2(
      this.config.get('GOOGLE_CLIENT_ID', { infer: true }),
      this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }),
      resolveDriveRedirectUri({
        GOOGLE_DRIVE_REDIRECT_URI: this.config.get('GOOGLE_DRIVE_REDIRECT_URI', { infer: true }),
        GOOGLE_AUTH_REDIRECT_URI: this.config.get('GOOGLE_AUTH_REDIRECT_URI', { infer: true }),
      }),
    );
  }

  private drive(refreshToken: string) {
    const auth = this.client();
    auth.setCredentials({ refresh_token: refreshToken });
    return google.drive({ version: 'v3', auth });
  }

  buildAuthUrl(state: string): string {
    return this.client().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent', // garantiza refresh_token aunque el usuario ya haya autorizado antes
      include_granted_scopes: true, // OAuth incremental: suma Drive al consentimiento existente
      scope: DRIVE_SCOPES,
      state,
    });
  }

  async exchangeCode(code: string): Promise<{ refreshToken: string | null; email: string | null; scopeGranted: boolean }> {
    const auth = this.client();
    const { tokens } = await call('getToken', () => auth.getToken(code));
    auth.setCredentials(tokens);
    // Con el consentimiento granular de Google el usuario puede desmarcar Drive:
    // sin ese scope cada respaldo fallaría con 403, así que se detecta aquí.
    const scopeGranted = (tokens.scope ?? '').split(/\s+/).some((s) => DRIVE_SCOPES.includes(s));
    let email: string | null = null;
    try {
      const about = await withTimeout(google.drive({ version: 'v3', auth }).about.get({ fields: 'user(emailAddress)' }), 'about');
      email = about.data.user?.emailAddress ?? null;
    } catch {
      /* el email es informativo: no bloquea la conexión */
    }
    return { refreshToken: tokens.refresh_token ?? null, email, scopeGranted };
  }

  async ensureFolder(refreshToken: string, knownFolderId: string | null): Promise<string> {
    const drive = this.drive(refreshToken);
    if (knownFolderId) {
      try {
        const f = await call('files.get', () => drive.files.get({ fileId: knownFolderId, fields: 'id, trashed' }));
        if (f.data.id && !f.data.trashed) return f.data.id;
      } catch (e) {
        if (e instanceof DriveAuthError || e instanceof DriveTimeoutError) throw e;
        /* la carpeta fue borrada (404): se busca/crea de nuevo */
      }
    }
    const found = await call('files.list', () =>
      drive.files.list({
        q: `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'files(id)',
        spaces: 'drive',
        pageSize: 1,
      }),
    );
    const existing = found.data.files?.[0]?.id;
    if (existing) return existing;
    const created = await call('files.create(folder)', () =>
      drive.files.create({
        requestBody: { name: DRIVE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' },
        fields: 'id',
      }),
    );
    if (!created.data.id) throw new Error('Drive no devolvió el id de la carpeta');
    return created.data.id;
  }

  /**
   * Cada respaldo es un archivo NUEVO con fecha y hora en el nombre (historial),
   * no se sobrescribe el anterior. Subida simple (multipart): el snapshot es JSON
   * pequeño (KB), muy por debajo del límite de 5 MB de uploadType=multipart.
   */
  async upload(refreshToken: string, folderId: string, fileName: string, content: Buffer): Promise<DriveUploadResult> {
    const res = await call('files.create(backup)', () =>
      this.drive(refreshToken).files.create({
        requestBody: { name: fileName, parents: [folderId], mimeType: 'application/json' },
        media: { mimeType: 'application/json', body: Readable.from([content]) },
        fields: 'id, size',
      }),
    );
    if (!res.data.id) throw new Error('Drive no devolvió el id del archivo');
    return { id: res.data.id, sizeBytes: Number(res.data.size ?? content.length) };
  }

  async revoke(refreshToken: string): Promise<void> {
    try {
      await withTimeout(this.client().revokeToken(refreshToken), 'revokeToken', 10_000);
    } catch {
      /* best effort: el token se borra de la BD igualmente */
    }
  }
}

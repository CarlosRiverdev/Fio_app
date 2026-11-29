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
  /** Canjea el `code` del callback; devuelve el refresh token y el email de la cuenta. */
  exchangeCode(code: string): Promise<{ refreshToken: string | null; email: string | null }>;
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

function isInvalidGrant(e: unknown): boolean {
  const err = e as { response?: { data?: { error?: string } }; message?: string; code?: number | string };
  return err?.response?.data?.error === 'invalid_grant' || /invalid_grant|unauthorized_client/i.test(err?.message ?? '') || err?.code === 401;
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

  async exchangeCode(code: string): Promise<{ refreshToken: string | null; email: string | null }> {
    const auth = this.client();
    const { tokens } = await auth.getToken(code);
    auth.setCredentials(tokens);
    let email: string | null = null;
    try {
      const about = await google.drive({ version: 'v3', auth }).about.get({ fields: 'user(emailAddress)' });
      email = about.data.user?.emailAddress ?? null;
    } catch {
      /* el email es informativo: no bloquea la conexión */
    }
    return { refreshToken: tokens.refresh_token ?? null, email };
  }

  async ensureFolder(refreshToken: string, knownFolderId: string | null): Promise<string> {
    const drive = this.drive(refreshToken);
    try {
      if (knownFolderId) {
        try {
          const f = await drive.files.get({ fileId: knownFolderId, fields: 'id, trashed' });
          if (f.data.id && !f.data.trashed) return f.data.id;
        } catch (e) {
          if (isInvalidGrant(e)) throw e;
          /* la carpeta fue borrada: se busca/crea de nuevo */
        }
      }
      const found = await drive.files.list({
        q: `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'files(id)',
        spaces: 'drive',
        pageSize: 1,
      });
      const existing = found.data.files?.[0]?.id;
      if (existing) return existing;
      const created = await drive.files.create({
        requestBody: { name: DRIVE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' },
        fields: 'id',
      });
      return created.data.id!;
    } catch (e) {
      if (isInvalidGrant(e)) throw new DriveAuthError('Google revocó el acceso a Drive');
      throw e;
    }
  }

  async upload(refreshToken: string, folderId: string, fileName: string, content: Buffer): Promise<DriveUploadResult> {
    try {
      const res = await this.drive(refreshToken).files.create({
        requestBody: { name: fileName, parents: [folderId], mimeType: 'application/json' },
        media: { mimeType: 'application/json', body: Readable.from(content) },
        fields: 'id, size',
      });
      return { id: res.data.id!, sizeBytes: Number(res.data.size ?? content.length) };
    } catch (e) {
      if (isInvalidGrant(e)) throw new DriveAuthError('Google revocó el acceso a Drive');
      throw e;
    }
  }

  async revoke(refreshToken: string): Promise<void> {
    try {
      await this.client().revokeToken(refreshToken);
    } catch {
      /* best effort: el token se borra de la BD igualmente */
    }
  }
}

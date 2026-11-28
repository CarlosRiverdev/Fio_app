import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Auth, type drive_v3, google } from 'googleapis';
import { CryptoService } from '../../common/crypto/crypto.service.js';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Scope mínimo: sólo archivos creados por la app en el Drive del usuario. */
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];

/** OAuth 2.0 Google + respaldo en Drive API v3. */
@Injectable()
export class GoogleBackupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  createOAuthClient(): Auth.OAuth2Client {
    const clientId = this.config.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.config.get('GOOGLE_CLIENT_SECRET', { infer: true });
    const redirectUri = this.config.get('GOOGLE_REDIRECT_URI', { infer: true });
    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException('Google OAuth no configurado');
    }
    return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  }

  getAuthUrl(state: string): string {
    return this.createOAuthClient().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: DRIVE_SCOPES,
      state,
    });
  }

  /** Cliente Drive v3 autenticado con el refresh token (descifrado) del negocio. */
  driveFor(refreshTokenEnc: string): drive_v3.Drive {
    const auth = this.createOAuthClient();
    auth.setCredentials({ refresh_token: this.crypto.decrypt(refreshTokenEnc) });
    return google.drive({ version: 'v3', auth });
  }
}

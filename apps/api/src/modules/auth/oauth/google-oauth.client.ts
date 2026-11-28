import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Auth, google } from 'googleapis';
import type { Env } from '../../../config/env.validation.js';

/** Scopes mínimos para identificar al usuario (OpenID Connect). */
export const GOOGLE_LOGIN_SCOPES = ['openid', 'email', 'profile'];

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** Wrapper delgado sobre googleapis (aislado para poder mockearlo en tests). */
@Injectable()
export class GoogleOAuthClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('GOOGLE_CLIENT_ID', { infer: true }) && this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }));
  }

  buildAuthUrl(state: string): string {
    return this.client().generateAuthUrl({
      scope: GOOGLE_LOGIN_SCOPES,
      access_type: 'online',
      prompt: 'select_account',
      include_granted_scopes: true,
      state,
    });
  }

  /** Intercambia el `code` y valida el id_token (firma, audiencia, expiración). */
  async getProfile(code: string): Promise<GoogleProfile> {
    const client = this.client();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new Error('Google no devolvió id_token');
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.get('GOOGLE_CLIENT_ID', { infer: true }),
    });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email) throw new Error('id_token sin sub/email');
    return {
      sub: p.sub,
      email: p.email.toLowerCase(),
      emailVerified: p.email_verified === true,
      name: p.name ?? null,
      picture: p.picture ?? null,
    };
  }

  private client(): Auth.OAuth2Client {
    const clientId = this.config.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.config.get('GOOGLE_CLIENT_SECRET', { infer: true });
    if (!clientId || !clientSecret) throw new ServiceUnavailableException('Inicio con Google no configurado');
    return new google.auth.OAuth2(clientId, clientSecret, this.config.get('GOOGLE_AUTH_REDIRECT_URI', { infer: true }));
  }
}

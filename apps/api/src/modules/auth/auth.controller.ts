import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  StandardSchemaValidationPipe,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import {
  AuthExchangeCodeSchema,
  AuthPlatformSchema,
  DevLoginSchema,
  RefreshTokenRequestSchema,
  type AuthExchangeCodeDto,
  type AuthMeResponse,
  type AuthPlatform,
  type AuthSessionResponse,
  type RefreshTokenRequestDto,
} from '@fio/shared';
import type { z } from 'zod';
import type { Env } from '../../config/env.validation.js';
import { AuthService } from './auth.service.js';
import { CurrentUserId } from './decorators/current-user-id.decorator.js';
import { DevLoginGuard } from './guards/dev-login.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { GoogleOAuthClient } from './oauth/google-oauth.client.js';
import { OAUTH_STATE_TTL_MS, OAuthStateService } from './oauth/oauth-state.service.js';
import { OneTimeCodeStore } from './oauth/one-time-code.store.js';

export const OAUTH_NONCE_COOKIE = 'fio_oauth_nonce';
const OAUTH_COOKIE_PATH = '/api/auth/google';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly google: GoogleOAuthClient,
    private readonly oauthState: OAuthStateService,
    private readonly codes: OneTimeCodeStore,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** GET /api/auth/google?platform=web|android — inicia OAuth 2.0 con `state` firmado. */
  @Get('google')
  startGoogle(@Query('platform') platformRaw: unknown, @Res() res: Response): void {
    if (!this.google.isConfigured()) throw new ServiceUnavailableException('Inicio con Google no configurado');
    const platform = AuthPlatformSchema.catch('web').parse(platformRaw);
    const nonce = this.oauthState.newNonce();
    res.cookie(OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'lax', // se envía en el redirect top-level desde accounts.google.com
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      path: OAUTH_COOKIE_PATH,
      maxAge: OAUTH_STATE_TTL_MS,
    });
    res.redirect(HttpStatus.FOUND, this.google.buildAuthUrl(this.oauthState.sign({ platform, nonce })));
  }

  /**
   * GET /api/auth/google/callback — valida `state` (400 si fue alterado),
   * intercambia el `code`, hace upsert del usuario y redirige con un código de
   * un solo uso. Nunca se ponen JWT en la URL.
   */
  @Get('google/callback')
  async googleCallback(
    @Query('state') state: unknown,
    @Query('code') code: unknown,
    @Query('error') error: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const { platform } = this.oauthState.verify(state, readCookie(req, OAUTH_NONCE_COOKIE));
    res.clearCookie(OAUTH_NONCE_COOKIE, { path: OAUTH_COOKIE_PATH });

    if (typeof error === 'string' || typeof code !== 'string' || !code) {
      return res.redirect(HttpStatus.FOUND, this.callbackUrl(platform, { error: error === 'access_denied' ? 'access_denied' : 'google_error' }));
    }
    try {
      const profile = await this.google.getProfile(code);
      const user = await this.authService.upsertGoogleUser(profile);
      return res.redirect(HttpStatus.FOUND, this.callbackUrl(platform, { code: this.codes.issue(user.id) }));
    } catch (e) {
      const reason = e instanceof HttpException && e.getStatus() === HttpStatus.FORBIDDEN ? 'account_rejected' : 'google_error';
      this.logger.warn(`Callback de Google falló (${reason}): ${(e as Error).message}`);
      return res.redirect(HttpStatus.FOUND, this.callbackUrl(platform, { error: reason }));
    }
  }

  /** POST /api/auth/exchange-code — canjea el código de un solo uso por la sesión. */
  @Post('exchange-code')
  @HttpCode(HttpStatus.OK)
  async exchangeCode(
    @Body({ schema: AuthExchangeCodeSchema, pipes: [StandardSchemaValidationPipe] }) dto: AuthExchangeCodeDto,
  ): Promise<AuthSessionResponse> {
    const userId = this.codes.consume(dto.code);
    if (!userId) throw new UnauthorizedException('Código inválido, usado o expirado');
    return this.authService.issueSession(userId);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body({ schema: RefreshTokenRequestSchema, pipes: [StandardSchemaValidationPipe] }) dto: RefreshTokenRequestDto,
  ): Promise<AuthSessionResponse> {
    return this.authService.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(
    @Body({ schema: RefreshTokenRequestSchema, pipes: [StandardSchemaValidationPipe] }) dto: RefreshTokenRequestDto,
  ): Promise<void> {
    return this.authService.logout(dto.refreshToken);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUserId() userId: string): Promise<AuthMeResponse> {
    return this.authService.getMe(userId);
  }

  /** POST /api/auth/dev-login — sólo si NODE_ENV !== production y AUTH_DEV_LOGIN_ENABLED=true; si no, 404. */
  @Post('dev-login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(DevLoginGuard)
  async devLogin(
    @Body({ schema: DevLoginSchema, pipes: [StandardSchemaValidationPipe] }) dto: z.output<typeof DevLoginSchema>,
  ): Promise<AuthSessionResponse> {
    const user = await this.authService.upsertDevUser(dto.email, dto.name);
    return this.authService.issueSession(user.id);
  }

  private callbackUrl(platform: AuthPlatform, params: Record<string, string>): string {
    const base =
      platform === 'android'
        ? this.config.get('ANDROID_AUTH_CALLBACK_URL', { infer: true })
        : `${this.config.get('FRONTEND_URL', { infer: true }).replace(/\/+$/, '')}/auth/callback`;
    return `${base}?${new URLSearchParams(params).toString()}`;
  }
}

/** Lee una cookie sin depender de cookie-parser. */
export function readCookie(req: Pick<Request, 'headers'>, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

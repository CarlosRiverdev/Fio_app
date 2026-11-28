import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AuthMeResponse, AuthSessionResponse, PublicUser } from '@fio/shared';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BUSINESS_PROFILE_SELECT, toBusinessProfile } from '../business/business.mapper.js';
import type { GoogleProfile } from './oauth/google-oauth.client.js';

/** Contrato del access token (único para toda la API). */
export interface JwtPayload {
  sub: string; // userId
  /** Tenant — toda consulta debe filtrar por este valor. `null` = onboarding pendiente. */
  businessId: string | null;
  role: 'OWNER' | 'MANAGER';
}

interface RefreshPayload {
  sub: string;
  typ: 'refresh';
  jti: string;
}

const USER_SESSION_SELECT = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
  role: true,
  businessId: true,
  isActive: true,
  business: { select: BUSINESS_PROFILE_SELECT },
} as const;

/** SHA-256: el refresh token es un JWT de alta entropía, no necesita Argon2. */
export const hashRefreshToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Google OAuth (upsert de usuario), JWT access + refresh con rotación. */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  hashPassword(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  verifyPassword(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain);
  }

  signAccessToken(payload: JwtPayload): Promise<string> {
    return this.jwt.signAsync({ sub: payload.sub, businessId: payload.businessId, role: payload.role });
  }

  /**
   * Crea o vincula el usuario de Google. Busca primero por `googleId` y luego
   * por email (sólo si Google lo verificó) para enlazar cuentas existentes.
   */
  async upsertGoogleUser(profile: GoogleProfile): Promise<{ id: string }> {
    if (!profile.emailVerified) {
      throw new ForbiddenException('Tu correo de Google no está verificado');
    }
    const name = (profile.name?.trim() || profile.email.split('@')[0] || 'Usuario').slice(0, 120);
    const byGoogle = await this.prisma.user.findUnique({ where: { googleId: profile.sub }, select: { id: true, isActive: true } });
    if (byGoogle) {
      if (!byGoogle.isActive) throw new ForbiddenException('Cuenta desactivada');
      return this.prisma.user.update({
        where: { id: byGoogle.id },
        data: { avatarUrl: profile.picture, lastLoginAt: new Date() },
        select: { id: true },
      });
    }
    const byEmail = await this.prisma.user.findUnique({
      where: { email: profile.email },
      select: { id: true, googleId: true, isActive: true },
    });
    if (byEmail) {
      if (!byEmail.isActive) throw new ForbiddenException('Cuenta desactivada');
      if (byEmail.googleId && byEmail.googleId !== profile.sub) {
        throw new ForbiddenException('Este correo ya está vinculado a otra cuenta de Google');
      }
      return this.prisma.user.update({
        where: { id: byEmail.id },
        data: { googleId: profile.sub, avatarUrl: profile.picture, lastLoginAt: new Date() },
        select: { id: true },
      });
    }
    return this.prisma.user.create({
      data: { googleId: profile.sub, email: profile.email, name, avatarUrl: profile.picture, lastLoginAt: new Date() },
      select: { id: true },
    });
  }

  /** Usuario local para POST /auth/dev-login (sin Google). */
  async upsertDevUser(email: string, name: string): Promise<{ id: string }> {
    const normalized = email.toLowerCase();
    return this.prisma.user.upsert({
      where: { email: normalized },
      update: { lastLoginAt: new Date() },
      create: { email: normalized, name, lastLoginAt: new Date() },
      select: { id: true },
    });
  }

  /** Emite access + refresh (rota el refresh guardado) y devuelve la sesión completa. */
  async issueSession(userId: string): Promise<AuthSessionResponse> {
    const me = await this.getMe(userId);
    const refreshToken = await this.signRefreshToken(userId);
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash: hashRefreshToken(refreshToken) },
    });
    const accessToken = await this.signAccessToken({ sub: me.user.id, businessId: me.user.businessId, role: me.user.role });
    return { ...me, accessToken, refreshToken };
  }

  /**
   * Rota el refresh token. La actualización es condicional sobre el hash
   * vigente: si dos refresh concurrentes usan el mismo token, sólo uno gana.
   * El `businessId` se relee de BD (refleja un onboarding recién completado).
   */
  async refresh(refreshToken: string): Promise<AuthSessionResponse> {
    const payload = await this.verifyRefreshToken(refreshToken);
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, isActive: true, refreshTokenHash: true },
    });
    const presented = hashRefreshToken(refreshToken);
    if (!user || !user.isActive || !user.refreshTokenHash || !safeEqualHex(user.refreshTokenHash, presented)) {
      throw new UnauthorizedException('Sesión inválida o revocada');
    }
    const me = await this.getMe(user.id);
    const nextRefresh = await this.signRefreshToken(user.id);
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, refreshTokenHash: presented },
      data: { refreshTokenHash: hashRefreshToken(nextRefresh) },
    });
    if (count !== 1) throw new UnauthorizedException('Sesión inválida o revocada');
    const accessToken = await this.signAccessToken({ sub: me.user.id, businessId: me.user.businessId, role: me.user.role });
    return { ...me, accessToken, refreshToken: nextRefresh };
  }

  /** Revoca el refresh token presentado. Idempotente: nunca revela si era válido. */
  async logout(refreshToken: string): Promise<void> {
    let payload: RefreshPayload;
    try {
      payload = await this.verifyRefreshToken(refreshToken, { ignoreExpiration: true });
    } catch {
      return;
    }
    await this.prisma.user.updateMany({
      where: { id: payload.sub, refreshTokenHash: hashRefreshToken(refreshToken) },
      data: { refreshTokenHash: null },
    });
  }

  async getMe(userId: string): Promise<AuthMeResponse> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: USER_SESSION_SELECT });
    if (!user || !user.isActive) throw new UnauthorizedException('Usuario no encontrado');
    const publicUser: PublicUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
      role: user.role,
      businessId: user.businessId,
    };
    return {
      user: publicUser,
      business: user.business ? toBusinessProfile(user.business) : null,
      needsOnboarding: user.businessId === null,
    };
  }

  private signRefreshToken(userId: string): Promise<string> {
    const payload: RefreshPayload = { sub: userId, typ: 'refresh', jti: randomUUID() };
    return this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
      expiresIn: this.config.get('JWT_REFRESH_TTL', { infer: true }) as never,
    });
  }

  private async verifyRefreshToken(token: string, opts: { ignoreExpiration?: boolean } = {}): Promise<RefreshPayload> {
    let payload: RefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(token, {
        secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
        ignoreExpiration: opts.ignoreExpiration ?? false,
      });
    } catch {
      throw new UnauthorizedException('Sesión inválida o expirada');
    }
    if (payload?.typ !== 'refresh' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException('Sesión inválida o expirada');
    }
    return payload;
  }
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

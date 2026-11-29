import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env.validation.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { AuthService, hashRefreshToken, type JwtPayload } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { resolveBusinessId } from './decorators/current-business-id.decorator.js';

const ACCESS = 'a'.repeat(40);
const REFRESH = 'r'.repeat(40);
const USER_ID = '22222222-2222-4222-8222-222222222222';
const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';

const config = {
  get: (k: keyof Env) => ({ JWT_REFRESH_SECRET: REFRESH, JWT_REFRESH_TTL: '30d' })[k as 'JWT_REFRESH_SECRET'],
} as unknown as ConfigService<Env, true>;

function setup(user: Record<string, unknown> = {}) {
  const jwt = new JwtService({ secret: ACCESS, signOptions: { expiresIn: '15m' } });
  const db = {
    id: USER_ID,
    name: 'Ana',
    email: 'ana@x.com',
    avatarUrl: null,
    role: 'OWNER',
    businessId: null as string | null,
    isActive: true,
    business: null,
    refreshTokenHash: null as string | null,
    googleId: null as string | null,
    ...user,
  };
  const prisma = {
    user: {
      findUnique: vi.fn(async () => db),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(db, data);
        return { id: db.id };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { refreshTokenHash: string }; data: Record<string, unknown> }) => {
        if (db.refreshTokenHash !== where.refreshTokenHash) return { count: 0 };
        Object.assign(db, data);
        return { count: 1 };
      }),
      create: vi.fn(async () => ({ id: 'new-user' })),
    },
  };
  const service = new AuthService(prisma as unknown as PrismaService, jwt, config);
  return { service, prisma, db, jwt };
}

describe('AuthService — sesión', () => {
  it('issueSession guarda sólo el hash del refresh y marca needsOnboarding sin negocio', async () => {
    const { service, db, jwt } = setup();
    const s = await service.issueSession(USER_ID);
    expect(s.needsOnboarding).toBe(true);
    expect(db.refreshTokenHash).toBe(hashRefreshToken(s.refreshToken));
    expect(db.refreshTokenHash).not.toContain(s.refreshToken);
    const payload = await jwt.verifyAsync<JwtPayload>(s.accessToken);
    expect(payload).toMatchObject({ sub: USER_ID, businessId: null, role: 'OWNER' });
  });

  it('refresh rota el token: el anterior queda inválido (401)', async () => {
    const { service } = setup();
    const first = await service.issueSession(USER_ID);
    const second = await service.refresh(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(service.refresh(first.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.refresh(second.refreshToken)).resolves.toBeTruthy();
  });

  it('refresh relee businessId de la BD (post-onboarding)', async () => {
    const { service, db, jwt } = setup();
    const s = await service.issueSession(USER_ID);
    db.businessId = BUSINESS_ID;
    const next = await service.refresh(s.refreshToken);
    expect((await jwt.verifyAsync<JwtPayload>(next.accessToken)).businessId).toBe(BUSINESS_ID);
  });

  it('refresh rechaza (401) un access token usado como refresh', async () => {
    const { service } = setup();
    const s = await service.issueSession(USER_ID);
    await expect(service.refresh(s.accessToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logout revoca el refresh token', async () => {
    const { service, db } = setup();
    const s = await service.issueSession(USER_ID);
    await service.logout(s.refreshToken);
    expect(db.refreshTokenHash).toBeNull();
    await expect(service.refresh(s.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('AuthService — upsertGoogleUser', () => {
  const profile = { sub: 'g-123', email: 'ana@x.com', emailVerified: true, name: 'Ana', picture: 'https://p' };

  it('rechaza correos no verificados por Google', async () => {
    const { service } = setup();
    await expect(service.upsertGoogleUser({ ...profile, emailVerified: false })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('crea el usuario sin negocio ni contraseña cuando no existe', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(null as never);
    await service.upsertGoogleUser(profile);
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ googleId: 'g-123', email: 'ana@x.com' }) }),
    );
    const data = prisma.user.create.mock.calls[0]![0 as never] as { data: Record<string, unknown> };
    expect(data.data).not.toHaveProperty('passwordHash');
    expect(data.data).not.toHaveProperty('businessId');
  });

  it('no enlaza un email ya vinculado a otra cuenta de Google', async () => {
    const { service, prisma } = setup({ googleId: 'otro' });
    prisma.user.findUnique.mockResolvedValueOnce(null as never);
    await expect(service.upsertGoogleUser(profile)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('JwtAuthGuard + @CurrentBusinessId()', () => {
  const jwt = new JwtService({ secret: ACCESS });
  const guard = new JwtAuthGuard(jwt);
  const ctxFor = (token: string) => {
    const req = { headers: { authorization: `Bearer ${token}` } } as { headers: object; user?: JwtPayload };
    return { req, ctx: { switchToHttp: () => ({ getRequest: () => req }) } as never };
  };

  it('acepta tokens sin negocio (onboarding pendiente) pero las rutas de negocio responden 403', async () => {
    const { req, ctx } = ctxFor(await jwt.signAsync({ sub: USER_ID, businessId: null, role: 'OWNER' }));
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(() => resolveBusinessId(req.user)).toThrow(ForbiddenException);
  });

  it('con negocio, @CurrentBusinessId() devuelve el businessId del JWT', async () => {
    const { req, ctx } = ctxFor(await jwt.signAsync({ sub: USER_ID, businessId: BUSINESS_ID, role: 'OWNER' }));
    await guard.canActivate(ctx);
    expect(resolveBusinessId(req.user)).toBe(BUSINESS_ID);
  });

  it('rechaza (401) tokens firmados con otro secreto (p. ej. refresh)', async () => {
    const other = new JwtService({ secret: REFRESH });
    const { ctx } = ctxFor(await other.signAsync({ sub: USER_ID, businessId: BUSINESS_ID, role: 'OWNER' }));
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

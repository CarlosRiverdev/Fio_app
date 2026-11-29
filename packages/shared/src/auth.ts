import { z } from 'zod';
import { BusinessProfileSchema } from './business';
import { UserRole } from './enums';

/* -------------------------------------------------------------------------- */
/* Autenticación: Google OAuth 2.0 + JWT access/refresh (RF-01)                */
/* -------------------------------------------------------------------------- */

export const AUTH_PLATFORMS = ['web', 'android'] as const;
export type AuthPlatform = (typeof AUTH_PLATFORMS)[number];

/** Deep link registrado en AndroidManifest (intent-filter). */
export const ANDROID_AUTH_CALLBACK_URL = 'fioapp://auth/callback';
/** TTL del código de un solo uso que reemplaza a los JWT en la URL. */
export const ONE_TIME_CODE_TTL_SECONDS = 60;

export const AuthPlatformSchema = z.enum(AUTH_PLATFORMS).default('web');

/** POST /api/auth/exchange-code */
export const AuthExchangeCodeSchema = z.object({
  code: z.string().trim().min(20).max(200),
});
export type AuthExchangeCodeDto = z.output<typeof AuthExchangeCodeSchema>;

/** POST /api/auth/refresh y POST /api/auth/logout */
export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().trim().min(20).max(4096),
});
export type RefreshTokenRequestDto = z.output<typeof RefreshTokenRequestSchema>;

/** POST /api/auth/dev-login (sólo desarrollo con AUTH_DEV_LOGIN_ENABLED=true). */
export const DevLoginSchema = z.object({
  email: z.email().max(254).default('dev@fio.local'),
  name: z.string().trim().min(2).max(80).default('Usuario de prueba'),
});
export type DevLoginInput = z.input<typeof DevLoginSchema>;

export const PublicUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum([UserRole.OWNER, UserRole.MANAGER]),
  businessId: z.uuid().nullable(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

/** GET /api/auth/me */
export const AuthMeResponseSchema = z.object({
  user: PublicUserSchema,
  business: BusinessProfileSchema.nullable(),
  needsOnboarding: z.boolean(),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

/** Respuesta de exchange-code, refresh, dev-login y onboarding. */
export const AuthSessionResponseSchema = AuthMeResponseSchema.extend({
  accessToken: z.string(),
  refreshToken: z.string(),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

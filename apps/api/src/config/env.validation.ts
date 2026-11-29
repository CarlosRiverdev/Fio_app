import { z } from 'zod';

const emptyToUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:5173,capacitor://localhost,https://localhost'),

  DATABASE_URL: z.string().url(),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_REFRESH_TTL: z.string().default('30d'),

  /** 32 bytes en base64 (openssl rand -base64 32) — cifra tokens de Google. */
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'ENCRYPTION_KEY debe ser 32 bytes base64'),

  GOOGLE_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  GOOGLE_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
  /**
   * Callback del respaldo en Drive: <API>/api/backup/google/callback. Si se omite, se
   * deriva del ORIGEN de GOOGLE_AUTH_REDIRECT_URI (misma credencial OAuth "Aplicación web").
   */
  GOOGLE_DRIVE_REDIRECT_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  /** Callback del login con Google (RF-01): debe estar en "URIs de redirección autorizados". */
  GOOGLE_AUTH_REDIRECT_URI: z.preprocess(
    emptyToUndefined,
    z.string().url().default('http://localhost:3000/api/auth/google/callback'),
  ),

  /** Origen de la app web; destino de `${FRONTEND_URL}/auth/callback?code=...`. */
  FRONTEND_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://localhost:5173')),
  /** Deep link de Android (intent-filter en AndroidManifest.xml). */
  ANDROID_AUTH_CALLBACK_URL: z.preprocess(emptyToUndefined, z.string().default('fioapp://auth/callback')),
  /** Deep link de Android al volver de conectar Google Drive. */
  ANDROID_BACKUP_CALLBACK_URL: z.preprocess(emptyToUndefined, z.string().default('fioapp://backup/callback')),
  /** POST /api/auth/dev-login. Ignorado (404) si NODE_ENV=production. */
  AUTH_DEV_LOGIN_ENABLED: z.preprocess(
    (v) => (typeof v === 'string' ? ['1', 'true', 'yes'].includes(v.trim().toLowerCase()) : v),
    z.boolean().default(false),
  ),

  /** Proveedor del asistente de voz. Intercambiable sin tocar código. */
  LLM_PROVIDER: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.enum(['gemini', 'anthropic']).default('gemini'),
  ),
  /** Vacío = IA desactivada: /voice-ai/parse responde UNAVAILABLE (degradación elegante). */
  LLM_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Vacío = modelo por defecto del proveedor. */
  LLM_MODEL: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Timeout estricto por llamada al LLM (RNF-02.2). */
  LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(5000),
  /** Máx. peticiones de interpretación por negocio y minuto (protege la factura del LLM). */
  VOICE_AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(20),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Variables de entorno inválidas:\n${issues}`);
  }
  return parsed.data;
}

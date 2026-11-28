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

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),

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

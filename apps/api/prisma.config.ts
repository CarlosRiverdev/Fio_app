import { resolve } from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Variables de Neon (`neon deploy` / `neon env pull` las escriben en la raíz del monorepo).
// dotenv no sobrescribe: el entorno del proceso y la primera ruta cargada ganan.
config({ path: [resolve(import.meta.dirname, '../../.env.local'), resolve(import.meta.dirname, '.env')], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Migraciones por la conexión DIRECTA (sin -pooler): PgBouncer en modo transacción
    // rompe Prisma Migrate. La app usa DATABASE_URL (pooled) en PrismaService.
    // Fallback sólo para comandos que no conectan (validate/generate).
    url:
      process.env.DATABASE_URL_UNPOOLED ??
      process.env.DATABASE_URL ??
      'postgresql://fio:fio@localhost:5433/fio?schema=public',
  },
});

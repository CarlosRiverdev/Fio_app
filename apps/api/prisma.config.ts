import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Fallback sólo para comandos que no conectan (validate/generate).
    url:
      process.env.DATABASE_URL ??
      'postgresql://fio:fio@localhost:5433/fio?schema=public',
  },
});

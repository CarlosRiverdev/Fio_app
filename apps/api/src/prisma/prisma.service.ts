import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Env } from '../config/env.validation.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        // El adapter envía los Date como hora UTC SIN offset: si la sesión de PostgreSQL
        // tiene otra zona (p. ej. TZ=America/Bogota en docker-compose), los timestamptz se
        // guardarían desplazados y la aritmética de fechas en SQL (AT TIME ZONE, now())
        // fallaría. Forzar UTC en cada conexión hace el ida y vuelta exacto.
        options: '-c TimeZone=UTC',
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch (e) {
      // No tumbar el arranque: /api/health reportará la BD como caída.
      this.logger.error(`No se pudo conectar a PostgreSQL: ${(e as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

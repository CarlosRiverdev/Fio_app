import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { CryptoModule } from './common/crypto/crypto.module.js';
import { validateEnv } from './config/env.validation.js';
import { HealthController } from './health/health.controller.js';
import { PingController } from './health/ping.controller.js';
import { AlertsModule } from './modules/alerts/alerts.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BusinessModule } from './modules/business/business.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { FiosModule } from './modules/fios/fios.module.js';
import { BackupModule } from './modules/backup/backup.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { RemindersModule } from './modules/reminders/reminders.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { VoiceAiModule } from './modules/voice-ai/voice-ai.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
      // La primera ruta gana: el .env.local de la raíz (escrito por `neon deploy` /
      // `neon env pull`) aporta DATABASE_URL de Neon; apps/api/.env aporta el resto.
      // Funciona igual desde src/ y dist/ (misma profundidad).
      envFilePath: [resolve(import.meta.dirname, '../../../.env.local'), '.env'],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    CryptoModule,
    AuthModule,
    BusinessModule,
    ClientsModule,
    DashboardModule,
    FiosModule,
    PaymentsModule,
    VoiceAiModule,
    AlertsModule,
    RemindersModule,
    ReportsModule,
    BackupModule,
  ],
  controllers: [HealthController, PingController],
})
export class AppModule {}

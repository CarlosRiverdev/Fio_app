import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.validation.js';

/**
 * Red de seguridad: en Node >= 15 una promesa rechazada sin capturar termina el
 * proceso. En Render eso reinicia el servicio y, mientras tanto, el proxy
 * responde sin cabeceras CORS (la app lo ve como "sin conexión"). Se registra
 * y se sigue atendiendo; los errores de cada petición ya los maneja Nest.
 */
process.on('unhandledRejection', (reason) => {
  Logger.error(`Promesa rechazada sin capturar: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`, 'Process');
});

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix('api');
  // Logo del negocio viaja como data URL (<= 300 KB binario ≈ 410 KB base64).
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: buildCorsOrigins(config), credentials: true, exposedHeaders: ['Content-Disposition'] });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  Logger.log(`API escuchando en http://localhost:${port}/api`, 'Bootstrap');
}
/** CORS_ORIGINS + orígenes fijos de la app (web dev y WebView de Capacitor) + FRONTEND_URL. */
export function buildCorsOrigins(config: ConfigService<Env, true>): string[] {
  const origins = [
    ...config.get('CORS_ORIGINS', { infer: true }).split(','),
    'http://localhost:5173',
    'https://localhost',
    'capacitor://localhost',
    config.get('FRONTEND_URL', { infer: true }),
  ];
  return [...new Set(origins.map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean))];
}

await bootstrap();

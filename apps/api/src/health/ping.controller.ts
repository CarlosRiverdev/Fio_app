import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';

/**
 * Keep-alive liviano para Render: no inyecta PrismaService ni toca la BD,
 * así no despierta la compute de Neon (scale-to-zero). Público como /health.
 */
@Controller('ping')
export class PingController {
  @Get()
  @HttpCode(HttpStatus.OK)
  ping() {
    return { ok: true, timestamp: new Date().toISOString() };
  }
}

import { Controller, Get, HttpCode, HttpStatus, Post, Query, Res, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BackupConnectQuerySchema, type BackupConnectResponse, type BackupLogItem, type BackupStatus } from '@fio/shared';
import type { z } from 'zod';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { BackupService } from './backup.service.js';

@Controller('backup')
export class BackupController {
  constructor(private readonly backup: BackupService) {}

  /** GET /api/backup/google/connect?platform=web|android — URL de consentimiento (scope drive.file). */
  @Get('google/connect')
  @UseGuards(JwtAuthGuard)
  connect(
    @CurrentBusinessId() businessId: string,
    @CurrentUserId() userId: string,
    @Query({ schema: BackupConnectQuerySchema, pipes: [StandardSchemaValidationPipe] }) q: z.output<typeof BackupConnectQuerySchema>,
  ): BackupConnectResponse {
    return this.backup.connectUrl(businessId, userId, q.platform);
  }

  /**
   * GET /api/backup/google/callback — redirección de Google (SIN JWT). El negocio
   * sale del `state` firmado (400 si fue alterado, expiró o se reutilizó).
   */
  @Get('google/callback')
  async callback(@Query('state') state: unknown, @Query('code') code: unknown, @Query('error') error: unknown, @Res() res: Response): Promise<void> {
    res.redirect(HttpStatus.FOUND, await this.backup.handleCallback(state, code, error));
  }

  @Post('google/disconnect')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  disconnect(@CurrentBusinessId() businessId: string): Promise<BackupStatus> {
    return this.backup.disconnect(businessId);
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  status(@CurrentBusinessId() businessId: string): Promise<BackupStatus> {
    return this.backup.status(businessId);
  }

  /** POST /api/backup/run — 409 DRIVE_NOT_CONNECTED | DRIVE_RECONNECT_REQUIRED; 502 DRIVE_UPLOAD_FAILED. */
  @Post('run')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  run(@CurrentBusinessId() businessId: string): Promise<BackupLogItem> {
    return this.backup.run(businessId);
  }
}

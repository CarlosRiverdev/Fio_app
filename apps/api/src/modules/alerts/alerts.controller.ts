import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import { AlertListQuerySchema, type AlertListQuery, type AlertListResponse, type AlertReadResponse } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { uuidParam } from '../clients/clients.controller.js';
import { AlertsService } from './alerts.service.js';

@Controller('alerts')
@UseGuards(JwtAuthGuard)
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  /** GET /api/alerts?filter=ALL|DUE|DUE_TODAY|OVERDUE|UPCOMING — sincroniza y lista por urgencia. */
  @Get()
  list(
    @CurrentBusinessId() businessId: string,
    @Query({ schema: AlertListQuerySchema, pipes: [StandardSchemaValidationPipe] }) query: AlertListQuery,
  ): Promise<AlertListResponse> {
    return this.alertsService.list(businessId, query.filter);
  }

  /** Va antes de `:id/read` sólo por claridad: las rutas no colisionan. */
  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  readAll(@CurrentBusinessId() businessId: string): Promise<AlertReadResponse> {
    return this.alertsService.markAllRead(businessId);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  read(@CurrentBusinessId() businessId: string, @Param('id', uuidParam) id: string): Promise<AlertReadResponse> {
    return this.alertsService.markRead(businessId, id);
  }
}

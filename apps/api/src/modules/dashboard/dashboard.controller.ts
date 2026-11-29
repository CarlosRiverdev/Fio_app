import { Controller, Get, Query, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import { DashboardQuerySchema, type DashboardQuery, type DashboardResponse } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /** GET /api/dashboard?search=&status=&limit= — KPIs del negocio + cuentas recientes. */
  @Get()
  get(
    @CurrentBusinessId() businessId: string,
    @Query({ schema: DashboardQuerySchema, pipes: [StandardSchemaValidationPipe] }) query: DashboardQuery,
  ): Promise<DashboardResponse> {
    return this.dashboardService.get(businessId, query);
  }
}

import { Controller, Get, Query, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import { ReportsQuerySchema, type ReportsOverview, type ReportsQuery } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  /** GET /api/reports/overview?period=week|month|all&month=YYYY-MM */
  @Get('overview')
  overview(
    @CurrentBusinessId() businessId: string,
    @Query({ schema: ReportsQuerySchema, pipes: [StandardSchemaValidationPipe] }) query: ReportsQuery,
  ): Promise<ReportsOverview> {
    return this.reportsService.overview(businessId, query);
  }
}

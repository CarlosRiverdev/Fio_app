import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ExportController } from './export.controller.js';
import { ExportService } from './export.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** Reportes (RF-07.1) y exportación de la libreta CSV/PDF (RF-07.2). */
@Module({
  imports: [AuthModule],
  controllers: [ReportsController, ExportController],
  providers: [ReportsService, ExportService],
  exports: [ReportsService],
})
export class ReportsModule {}

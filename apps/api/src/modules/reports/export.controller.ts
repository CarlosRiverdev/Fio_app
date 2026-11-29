import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ExportService } from './export.service.js';

/** Exportación de la libreta (RF-07.2). El tenant sale sólo del JWT. */
@Controller('export')
@UseGuards(JwtAuthGuard)
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  /** GET /api/export/csv — CSV con BOM UTF-8 de todos los clientes activos. */
  @Get('csv')
  async csv(@CurrentBusinessId() businessId: string, @Res() res: Response): Promise<void> {
    const snap = await this.exportService.snapshot(businessId);
    send(res, Buffer.from(this.exportService.buildCsv(snap), 'utf8'), 'text/csv; charset=utf-8', this.exportService.fileName(snap, 'csv'));
  }

  /** GET /api/export/pdf — resumen + clientes con deuda ordenados por saldo. */
  @Get('pdf')
  async pdf(@CurrentBusinessId() businessId: string, @Res() res: Response): Promise<void> {
    const snap = await this.exportService.snapshot(businessId);
    send(res, await this.exportService.buildPdf(snap), 'application/pdf', this.exportService.fileName(snap, 'pdf'));
  }
}

function send(res: Response, body: Buffer, type: string, fileName: string): void {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Length', String(body.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

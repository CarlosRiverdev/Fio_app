import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Alertas de vencimiento/límite (cron) y plantillas WhatsApp. */
@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService) {}
}

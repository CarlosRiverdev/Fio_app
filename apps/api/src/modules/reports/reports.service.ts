import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Dashboard y reportes (consultas indexadas por businessId). */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}
}

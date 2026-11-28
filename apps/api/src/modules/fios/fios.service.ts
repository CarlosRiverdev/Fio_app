import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Creación de fíos con idempotencia y Decimal(12,2). */
@Injectable()
export class FiosService {
  constructor(private readonly prisma: PrismaService) {}
}

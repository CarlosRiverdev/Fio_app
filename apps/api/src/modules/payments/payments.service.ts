import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Registro de abonos con idempotencia y asignación FIFO. */
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}
}

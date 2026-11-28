import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Perfil del negocio, moneda, políticas de crédito y alertas. */
@Injectable()
export class BusinessService {
  constructor(private readonly prisma: PrismaService) {}
}

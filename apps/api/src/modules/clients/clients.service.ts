import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/** CRUD de clientes aislado por businessId. */
@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}
}

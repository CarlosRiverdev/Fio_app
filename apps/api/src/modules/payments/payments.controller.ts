import { Body, Controller, HttpCode, HttpStatus, Param, Post, Res, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CreatePaymentSchema, VoidMovementSchema, type CreatePaymentDto, type PaymentResponse, type VoidMovementDto } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { uuidParam } from '../clients/clients.controller.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';

@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentsController {
  constructor(private readonly ledger: AccountLedgerService) {}

  /** 201 al crear; 200 si la idempotencyKey ya existía (devuelve el original, sin tocar saldos). */
  @Post()
  async create(
    @CurrentBusinessId() businessId: string,
    @CurrentUserId() userId: string,
    @Body({ schema: CreatePaymentSchema, pipes: [StandardSchemaValidationPipe] }) dto: CreatePaymentDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentResponse> {
    const result = await this.ledger.createPayment(businessId, userId, dto);
    res.status(result.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  /** Anulación lógica (idempotente): recalcula saldo, FIFO y estado en la misma transacción. */
  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  void(
    @CurrentBusinessId() businessId: string,
    @Param('id', uuidParam) id: string,
    @Body({ schema: VoidMovementSchema, pipes: [StandardSchemaValidationPipe] }) dto: VoidMovementDto,
  ) {
    return this.ledger.voidPayment(businessId, id, dto.reason);
  }
}

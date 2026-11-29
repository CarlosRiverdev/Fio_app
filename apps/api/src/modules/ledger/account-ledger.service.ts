import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  OVERPAYMENT_CONFIRMATION_REQUIRED,
  addDaysIso,
  normalizeSearchText,
  type CreateFioDto,
  type CreateFioResponse,
  type CreatePaymentDto,
  type OverpaymentErrorBody,
  type PaymentResponse,
  type VoidFioResponse,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { isoToDbDate, loadLedgerContext, type LedgerContext } from './ledger-context.js';
import {
  CLIENT_SUMMARY_SELECT,
  FIO_SELECT,
  PAYMENT_SELECT,
  money,
  toClientSummary,
  toFio,
  toPayment,
} from './ledger.mapper.js';

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);

/** Señal interna: la idempotencyKey ya existía (detectado tras tomar el lock). Revierte la tx. */
class IdempotentReplay extends Error {
  constructor(readonly id: string) {
    super('idempotent replay');
  }
}

const isUniqueViolation = (e: unknown, field: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === 'P2002' &&
  JSON.stringify(e.meta ?? {}).includes(field);

/**
 * Libro de cuentas del cliente (RF-04, RNF-03.1, RNF-05). ÚNICO punto que
 * modifica saldos: la UI manual y el flujo de voz llaman a estos métodos.
 *
 * Toda operación:
 *  1. corre en `prisma.$transaction` y bloquea la fila del cliente con
 *     `SELECT ... FOR UPDATE` (serializa movimientos concurrentes del cliente);
 *  2. re-verifica la idempotencyKey DESPUÉS del lock (dos reintentos simultáneos
 *     no duplican); el índice único (businessId, idempotencyKey) es la red final;
 *  3. termina en `settle()`: aplica crédito sin asignar a fíos abiertos en FIFO
 *     (dueDate ASC, createdAt ASC) y recalcula Client.balance como
 *     SUM(fíos activos) - SUM(abonos activos) y oldestDueDate. Sólo Prisma.Decimal.
 */
@Injectable()
export class AccountLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /* --------------------------------- Fíos --------------------------------- */

  async createFio(businessId: string, userId: string | null, dto: CreateFioDto, now = new Date()): Promise<CreateFioResponse> {
    const existing = await this.prisma.fio.findUnique({
      where: { businessId_idempotencyKey: { businessId, idempotencyKey: dto.idempotencyKey } },
      select: { id: true },
    });
    if (existing) return this.replayFio(businessId, existing.id);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const ctx = await loadLedgerContext(tx, businessId, now);
        const clientId = dto.newClient ? await this.createQuickClient(tx, businessId, dto.newClient) : dto.clientId!;
        await this.lockClient(tx, businessId, clientId, { activeOnly: true });
        await this.assertKeyUnused(tx.fio, businessId, dto.idempotencyKey);

        const client = await tx.client.findUniqueOrThrow({ where: { id: clientId }, select: { termDays: true } });
        const dueDate = dto.dueDate ?? addDaysIso(ctx.today, client.termDays ?? ctx.defaultTermDays);
        const amount = new Prisma.Decimal(dto.amount);

        const fio = await tx.fio.create({
          data: {
            businessId,
            clientId,
            createdById: userId,
            amount,
            balance: amount,
            description: dto.notes ?? null,
            dueDate: isoToDbDate(dueDate),
            origin: dto.origin,
            idempotencyKey: dto.idempotencyKey,
            voiceTranscript: dto.voiceTranscript ?? null,
          },
          select: { id: true },
        });
        await this.settle(tx, businessId, clientId, now);
        return this.buildFioResponse(tx, businessId, fio.id, ctx, false);
      });
    } catch (e) {
      if (e instanceof IdempotentReplay) return this.replayFio(businessId, e.id);
      if (isUniqueViolation(e, 'idempotencyKey')) {
        const winner = await this.prisma.fio.findUnique({
          where: { businessId_idempotencyKey: { businessId, idempotencyKey: dto.idempotencyKey } },
          select: { id: true },
        });
        if (winner) return this.replayFio(businessId, winner.id);
      }
      if (isUniqueViolation(e, 'phone')) throw new ConflictException('Ya existe un cliente con ese teléfono');
      throw e;
    }
  }

  /** Anulación lógica: libera los abonos asignados al fío y recalcula. Idempotente. */
  async voidFio(businessId: string, fioId: string, reason?: string, now = new Date()): Promise<VoidFioResponse> {
    const found = await this.prisma.fio.findFirst({ where: { id: fioId, businessId }, select: { clientId: true } });
    if (!found) throw new NotFoundException('Fío no encontrado');

    return this.prisma.$transaction(async (tx) => {
      const ctx = await loadLedgerContext(tx, businessId, now);
      await this.lockClient(tx, businessId, found.clientId, { activeOnly: false });
      const fio = await tx.fio.findUniqueOrThrow({ where: { id: fioId }, select: { voidedAt: true } });
      if (!fio.voidedAt) {
        await tx.paymentAllocation.deleteMany({ where: { businessId, fioId } });
        await tx.fio.update({
          where: { id: fioId },
          data: { voidedAt: now, voidReason: reason ?? null, status: 'VOIDED', balance: ZERO },
        });
        await this.settle(tx, businessId, found.clientId, now);
      }
      const row = await tx.fio.findUniqueOrThrow({ where: { id: fioId }, select: FIO_SELECT });
      return { fio: toFio(row), client: await this.clientSummary(tx, found.clientId, ctx) };
    });
  }

  /* -------------------------------- Abonos -------------------------------- */

  async createPayment(businessId: string, userId: string | null, dto: CreatePaymentDto, now = new Date()): Promise<PaymentResponse> {
    const existing = await this.prisma.payment.findUnique({
      where: { businessId_idempotencyKey: { businessId, idempotencyKey: dto.idempotencyKey } },
      select: { id: true },
    });
    if (existing) return this.replayPayment(businessId, existing.id);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const ctx = await loadLedgerContext(tx, businessId, now);
        await this.lockClient(tx, businessId, dto.clientId, { activeOnly: true });
        await this.assertKeyUnused(tx.payment, businessId, dto.idempotencyKey);

        // Saldo leído DESPUÉS del lock: nadie más puede moverlo hasta el commit.
        const { balance } = await tx.client.findUniqueOrThrow({ where: { id: dto.clientId }, select: { balance: true } });
        const amount = new Prisma.Decimal(dto.amount);
        if (amount.gt(balance) && !dto.allowCreditBalance) {
          const owed = Prisma.Decimal.max(balance, ZERO);
          const body: OverpaymentErrorBody = {
            statusCode: 409,
            code: OVERPAYMENT_CONFIRMATION_REQUIRED,
            message: `El abono supera la deuda actual (${money(owed)}). Confirma para dejar ${money(amount.minus(owed))} como saldo a favor.`,
            currentBalance: money(balance),
            excess: money(amount.minus(owed)),
          };
          throw new ConflictException(body);
        }

        const payment = await tx.payment.create({
          data: {
            businessId,
            clientId: dto.clientId,
            createdById: userId,
            amount,
            method: dto.method,
            note: dto.notes ?? null,
            origin: dto.origin,
            idempotencyKey: dto.idempotencyKey,
            voiceTranscript: dto.voiceTranscript ?? null,
          },
          select: { id: true },
        });
        await this.settle(tx, businessId, dto.clientId, now);
        return this.buildPaymentResponse(tx, payment.id, ctx, false);
      });
    } catch (e) {
      if (e instanceof IdempotentReplay) return this.replayPayment(businessId, e.id);
      if (isUniqueViolation(e, 'idempotencyKey')) {
        const winner = await this.prisma.payment.findUnique({
          where: { businessId_idempotencyKey: { businessId, idempotencyKey: dto.idempotencyKey } },
          select: { id: true },
        });
        if (winner) return this.replayPayment(businessId, winner.id);
      }
      throw e;
    }
  }

  /** Anulación lógica: revierte sus asignaciones (los fíos vuelven a deber) y recalcula. Idempotente. */
  async voidPayment(businessId: string, paymentId: string, reason?: string, now = new Date()): Promise<PaymentResponse> {
    const found = await this.prisma.payment.findFirst({ where: { id: paymentId, businessId }, select: { clientId: true } });
    if (!found) throw new NotFoundException('Abono no encontrado');

    return this.prisma.$transaction(async (tx) => {
      const ctx = await loadLedgerContext(tx, businessId, now);
      await this.lockClient(tx, businessId, found.clientId, { activeOnly: false });
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
        select: { voidedAt: true, allocations: { select: { fioId: true, amount: true } } },
      });
      if (!payment.voidedAt) {
        for (const a of payment.allocations) {
          const fio = await tx.fio.findUniqueOrThrow({ where: { id: a.fioId }, select: { balance: true, voidedAt: true } });
          if (fio.voidedAt) continue;
          await tx.fio.update({ where: { id: a.fioId }, data: { balance: fio.balance.plus(a.amount), status: 'OPEN' } });
        }
        await tx.paymentAllocation.deleteMany({ where: { businessId, paymentId } });
        await tx.payment.update({ where: { id: paymentId }, data: { voidedAt: now, voidReason: reason ?? null } });
        await this.settle(tx, businessId, found.clientId, now);
      }
      return this.buildPaymentResponse(tx, paymentId, ctx, false);
    });
  }

  /* ------------------------------- Internos ------------------------------- */

  /**
   * Bloquea la fila del cliente hasta el fin de la transacción. Filtrar por
   * businessId hace imposible operar sobre clientes de otro negocio (404).
   */
  async lockClient(tx: Tx, businessId: string, clientId: string, opts: { activeOnly: boolean }): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Client"
      WHERE id = ${clientId}::uuid AND "businessId" = ${businessId}::uuid
      ${opts.activeOnly ? Prisma.sql`AND "isActive" = true` : Prisma.empty}
      FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Cliente no encontrado');
  }

  /**
   * Aplica crédito libre (abonos activos no asignados por completo) a los fíos
   * abiertos en FIFO y recalcula agregados del cliente. Debe llamarse con el
   * lock del cliente tomado.
   */
  async settle(tx: Tx, businessId: string, clientId: string, now: Date): Promise<void> {
    const payments = await tx.payment.findMany({
      where: { businessId, clientId, voidedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, amount: true, allocations: { select: { amount: true } } },
    });
    const credits = payments
      .map((p) => ({ id: p.id, free: p.allocations.reduce((acc, a) => acc.minus(a.amount), p.amount) }))
      .filter((c) => c.free.gt(0));

    if (credits.length > 0) {
      const openFios = await tx.fio.findMany({
        where: { businessId, clientId, status: 'OPEN', voidedAt: null, balance: { gt: 0 } },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, balance: true },
      });
      let ci = 0;
      for (const fio of openFios) {
        let pending = fio.balance;
        while (pending.gt(0) && ci < credits.length) {
          const credit = credits[ci]!;
          const take = Prisma.Decimal.min(pending, credit.free);
          await tx.paymentAllocation.upsert({
            where: { paymentId_fioId: { paymentId: credit.id, fioId: fio.id } },
            create: { businessId, paymentId: credit.id, fioId: fio.id, amount: take },
            update: { amount: { increment: take } },
          });
          pending = pending.minus(take);
          credit.free = credit.free.minus(take);
          if (credit.free.isZero()) ci++;
        }
        if (!pending.equals(fio.balance)) {
          await tx.fio.update({
            where: { id: fio.id },
            data: { balance: pending, status: pending.isZero() ? 'PAID' : 'OPEN' },
          });
        }
        if (ci >= credits.length) break;
      }
    }

    const [fioSum, paySum, oldest] = await Promise.all([
      tx.fio.aggregate({ where: { businessId, clientId, voidedAt: null }, _sum: { amount: true } }),
      tx.payment.aggregate({ where: { businessId, clientId, voidedAt: null }, _sum: { amount: true } }),
      tx.fio.findFirst({
        where: { businessId, clientId, status: 'OPEN', voidedAt: null, balance: { gt: 0 } },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        select: { dueDate: true },
      }),
    ]);
    const balance = (fioSum._sum.amount ?? ZERO).minus(paySum._sum.amount ?? ZERO);
    await tx.client.update({
      where: { id: clientId },
      data: { balance, oldestDueDate: oldest?.dueDate ?? null, lastMovementAt: now },
    });
  }

  private async assertKeyUnused(
    delegate: Pick<Tx['fio'], 'findUnique'> | Pick<Tx['payment'], 'findUnique'>,
    businessId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const dup = await (delegate as Pick<Tx['fio'], 'findUnique'>).findUnique({
      where: { businessId_idempotencyKey: { businessId, idempotencyKey } },
      select: { id: true },
    });
    if (dup) throw new IdempotentReplay(dup.id);
  }

  private async createQuickClient(
    tx: Tx,
    businessId: string,
    c: NonNullable<CreateFioDto['newClient']>,
  ): Promise<string> {
    const created = await tx.client.create({
      data: {
        businessId,
        name: c.name,
        nameNormalized: normalizeSearchText(c.name),
        phoneCountryCode: c.phoneCountryCode ?? null,
        phoneNumber: c.phoneNumber ?? null,
      },
      select: { id: true },
    });
    return created.id;
  }

  private async clientSummary(db: Tx | PrismaService, clientId: string, ctx: LedgerContext) {
    const row = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: CLIENT_SUMMARY_SELECT });
    return toClientSummary(row, ctx);
  }

  private async buildFioResponse(db: Tx | PrismaService, businessId: string, fioId: string, ctx: LedgerContext, replayed: boolean) {
    const row = await db.fio.findFirstOrThrow({ where: { id: fioId, businessId }, select: FIO_SELECT });
    const client = await db.client.findUniqueOrThrow({ where: { id: row.clientId }, select: CLIENT_SUMMARY_SELECT });
    const limit = client.creditLimit ?? ctx.defaultCreditLimit;
    return {
      fio: toFio(row),
      client: toClientSummary(client, ctx),
      creditLimitExceeded: limit !== null && client.balance.gt(limit),
      replayed,
    };
  }

  private async buildPaymentResponse(db: Tx | PrismaService, paymentId: string, ctx: LedgerContext, replayed: boolean) {
    const row = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: PAYMENT_SELECT });
    return { payment: toPayment(row), client: await this.clientSummary(db, row.clientId, ctx), replayed };
  }

  private async replayFio(businessId: string, fioId: string): Promise<CreateFioResponse> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    return this.buildFioResponse(this.prisma, businessId, fioId, ctx, true);
  }

  private async replayPayment(businessId: string, paymentId: string): Promise<PaymentResponse> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    return this.buildPaymentResponse(this.prisma, paymentId, ctx, true);
  }
}

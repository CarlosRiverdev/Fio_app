import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DebtStatus,
  normalizeSearchText,
  type ClientListQuery,
  type ClientStatement,
  type ClientSummary,
  type CreateClientDto,
  type TimelineEntry,
  type UpdateClientDto,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { alertHorizon, dbDateToIso, isoToDbDate, loadLedgerContext } from '../ledger/ledger-context.js';
import { CLIENT_SUMMARY_SELECT, money, toClientSummary } from '../ledger/ledger.mapper.js';

/** Tope de la libreta en una sola respuesta (paginación en una etapa futura). */
export const CLIENT_LIST_LIMIT = 500;

const STATUS_RANK: Record<DebtStatus, number> = {
  [DebtStatus.OVERDUE]: 0,
  [DebtStatus.PENDING]: 1,
  [DebtStatus.UP_TO_DATE]: 2,
};

const PHONE_TAKEN = 'Ya existe un cliente con ese teléfono';
const isPhoneConflict = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** CRUD de clientes y estado de cuenta, siempre aislado por businessId (del JWT). */
@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(businessId: string, query: ClientListQuery): Promise<ClientSummary[]> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    const today = isoToDbDate(ctx.today);
    const horizon = isoToDbDate(alertHorizon(ctx));
    const and: Prisma.ClientWhereInput[] = [];

    if (query.search) {
      const name = normalizeSearchText(query.search);
      const digits = query.search.replace(/\D/g, '');
      const or: Prisma.ClientWhereInput[] = [];
      if (name) or.push({ nameNormalized: { contains: name } });
      if (digits.length >= 3) or.push({ phoneNumber: { contains: digits } });
      and.push(or.length > 0 ? { OR: or } : { id: { in: [] } });
    }
    // Los filtros replican computeDebtStatus en SQL (mismo "hoy" del negocio).
    switch (query.filter) {
      case 'WITH_DEBT':
        and.push({ balance: { gt: 0 } });
        break;
      case 'OVERDUE':
        and.push({ balance: { gt: 0 }, oldestDueDate: { lt: today } });
        break;
      case 'UP_TO_DATE':
        and.push({ OR: [{ balance: { lte: 0 } }, { oldestDueDate: null }, { oldestDueDate: { gt: horizon } }] });
        break;
    }

    const rows = await this.prisma.client.findMany({
      where: { businessId, isActive: true, AND: and },
      select: CLIENT_SUMMARY_SELECT,
      orderBy: [{ lastMovementAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: CLIENT_LIST_LIMIT,
    });
    // Prioridad: vencidos, por vencer, al día; dentro de cada grupo, actividad más reciente.
    return rows
      .map((r) => toClientSummary(r, ctx))
      .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.lastActivityAt.localeCompare(a.lastActivityAt));
  }

  async create(businessId: string, dto: CreateClientDto): Promise<ClientSummary> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    try {
      const row = await this.prisma.client.create({
        data: {
          businessId,
          name: dto.name,
          nameNormalized: normalizeSearchText(dto.name),
          phoneCountryCode: dto.phoneCountryCode ?? null,
          phoneNumber: dto.phoneNumber ?? null,
          creditLimit: dto.creditLimit ? new Prisma.Decimal(dto.creditLimit) : null,
          termDays: dto.termDays ?? null,
          notes: dto.notes ?? null,
        },
        select: CLIENT_SUMMARY_SELECT,
      });
      return toClientSummary(row, ctx);
    } catch (e) {
      if (isPhoneConflict(e)) throw new ConflictException(PHONE_TAKEN);
      throw e;
    }
  }

  /** Estado de cuenta: resumen + totales + timeline (reciente primero) con saldo corrido exacto. */
  async statement(businessId: string, clientId: string): Promise<ClientStatement> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, businessId },
      select: {
        ...CLIENT_SUMMARY_SELECT,
        fios: {
          select: {
            id: true, amount: true, balance: true, description: true, dueDate: true,
            origin: true, voidedAt: true, createdAt: true, updatedAt: true,
          },
        },
        payments: {
          select: {
            id: true, amount: true, method: true, note: true,
            origin: true, voidedAt: true, createdAt: true, updatedAt: true,
          },
        },
      },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');

    type Raw = Omit<TimelineEntry, 'runningBalance' | 'amount'> & { amountDec: Prisma.Decimal; sign: 1 | -1; at: Date };
    const raw: Raw[] = [
      ...client.fios.map((f): Raw => ({
        id: f.id, type: 'FIO', amountDec: f.amount, sign: 1, description: f.description, method: null,
        dueDate: dbDateToIso(f.dueDate), pendingAmount: f.voidedAt ? null : money(f.balance), origin: f.origin,
        voided: f.voidedAt !== null, voidedAt: f.voidedAt?.toISOString() ?? null, at: f.createdAt,
        createdAt: f.createdAt.toISOString(), updatedAt: f.updatedAt.toISOString(),
      })),
      ...client.payments.map((p): Raw => ({
        id: p.id, type: 'PAYMENT', amountDec: p.amount, sign: -1, description: p.note, method: p.method,
        dueDate: null, pendingAmount: null, origin: p.origin,
        voided: p.voidedAt !== null, voidedAt: p.voidedAt?.toISOString() ?? null, at: p.createdAt,
        createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));

    let running = new Prisma.Decimal(0);
    let totalFios = new Prisma.Decimal(0);
    let totalPayments = new Prisma.Decimal(0);
    const timeline: TimelineEntry[] = raw.map(({ amountDec, sign, at: _at, ...rest }) => {
      if (!rest.voided) {
        running = sign === 1 ? running.plus(amountDec) : running.minus(amountDec);
        if (sign === 1) totalFios = totalFios.plus(amountDec);
        else totalPayments = totalPayments.plus(amountDec);
      }
      return { ...rest, amount: money(amountDec), runningBalance: money(running) };
    });

    const limit = client.creditLimit ?? ctx.defaultCreditLimit;
    return {
      client: toClientSummary(client, ctx),
      effectiveCreditLimit: limit ? money(limit) : null,
      totalFios: money(totalFios),
      totalPayments: money(totalPayments),
      timeline: timeline.reverse(),
    };
  }

  async update(businessId: string, clientId: string, dto: UpdateClientDto): Promise<ClientSummary> {
    const ctx = await loadLedgerContext(this.prisma, businessId);
    const data: Prisma.ClientUpdateManyMutationInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
      data.nameNormalized = normalizeSearchText(dto.name);
    }
    if (dto.phoneNumber !== undefined) {
      data.phoneNumber = dto.phoneNumber;
      data.phoneCountryCode = dto.phoneCountryCode ?? null;
    }
    if (dto.creditLimit !== undefined) data.creditLimit = dto.creditLimit === null ? null : new Prisma.Decimal(dto.creditLimit);
    if (dto.termDays !== undefined) data.termDays = dto.termDays;
    if (dto.notes !== undefined) data.notes = dto.notes;
    try {
      const { count } = await this.prisma.client.updateMany({ where: { id: clientId, businessId, isActive: true }, data });
      if (count === 0) throw new NotFoundException('Cliente no encontrado');
    } catch (e) {
      if (isPhoneConflict(e)) throw new ConflictException(PHONE_TAKEN);
      throw e;
    }
    const row = await this.prisma.client.findUniqueOrThrow({ where: { id: clientId }, select: CLIENT_SUMMARY_SELECT });
    return toClientSummary(row, ctx);
  }

  /** Desactivación lógica: el historial financiero se conserva. */
  async deactivate(businessId: string, clientId: string): Promise<void> {
    const { count } = await this.prisma.client.updateMany({
      where: { id: clientId, businessId, isActive: true },
      data: { isActive: false },
    });
    if (count === 0) throw new NotFoundException('Cliente no encontrado');
  }
}

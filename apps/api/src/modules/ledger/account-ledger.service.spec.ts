import { NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import type { CreateFioResponse, PaymentResponse } from '@fio/shared';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { FiosController } from '../fios/fios.controller.js';
import { PaymentsController } from '../payments/payments.controller.js';
import { AccountLedgerService } from './account-ledger.service.js';

const BIZ = '11111111-1111-4111-8111-111111111111';

describe('AccountLedgerService (unidad)', () => {
  it('lockClient usa SELECT ... FOR UPDATE filtrando por businessId y responde 404 si no hay fila', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const svc = new AccountLedgerService({} as PrismaService);
    await expect(svc.lockClient({ $queryRaw: queryRaw } as never, BIZ, 'c', { activeOnly: true })).rejects.toBeInstanceOf(NotFoundException);
    const sql = (queryRaw.mock.calls[0]![0] as TemplateStringsArray).join('?');
    expect(sql).toMatch(/FOR UPDATE/);
    expect(sql).toMatch(/"businessId" = \?::uuid/);
  });

  it('idempotencyKey existente: devuelve el original sin abrir transacción', async () => {
    const $transaction = vi.fn();
    const prisma = {
      $transaction,
      fio: { findUnique: vi.fn().mockResolvedValue({ id: 'f1' }) },
    } as unknown as PrismaService;
    const svc = new AccountLedgerService(prisma);
    const replay = { replayed: true } as CreateFioResponse;
    const spy = vi.spyOn(svc as never as { replayFio: () => unknown }, 'replayFio').mockResolvedValue(replay);
    await expect(svc.createFio(BIZ, null, { idempotencyKey: 'k' } as never)).resolves.toBe(replay);
    expect($transaction).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalledWith(BIZ, 'f1');
  });
});

describe('Controladores de movimientos', () => {
  const res = () => ({ status: vi.fn() });

  it.each([
    [false, 201],
    [true, 200],
  ])('POST /fios replayed=%s -> HTTP %i', async (replayed, status) => {
    const ledger = { createFio: vi.fn().mockResolvedValue({ replayed }) };
    const r = res();
    await new FiosController(ledger as never).create(BIZ, 'u', {} as never, r as unknown as Response);
    expect(r.status).toHaveBeenCalledWith(status);
    expect(ledger.createFio).toHaveBeenCalledWith(BIZ, 'u', {});
  });

  it.each([
    [false, 201],
    [true, 200],
  ])('POST /payments replayed=%s -> HTTP %i', async (replayed, status) => {
    const ledger = { createPayment: vi.fn().mockResolvedValue({ replayed } as PaymentResponse) };
    const r = res();
    await new PaymentsController(ledger as never).create(BIZ, 'u', {} as never, r as unknown as Response);
    expect(r.status).toHaveBeenCalledWith(status);
  });
});

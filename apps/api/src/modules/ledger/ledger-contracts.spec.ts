import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';
import {
  ClientListQuerySchema,
  CreateClientSchema,
  CreateFioSchema,
  CreatePaymentSchema,
  computeDebtStatus,
  endOfMonthIso,
  formatMoney,
  halfAmount,
  subtractAmounts,
} from '@fio/shared';

const KEY = '0b6f3e5e-6a3f-4c4e-9a2b-3f1d2e4c5b6a';
const CLIENT = '1b6f3e5e-6a3f-4c4e-9a2b-3f1d2e4c5b6a';
const pipe = new StandardSchemaValidationPipe();
const body = (schema: unknown) => ({ type: 'body' as const, schema: schema as never });

describe('Validación de montos (CA-03: 400 Bad Request)', () => {
  it.each(['0', '0.00', '-5', '-0.01', '1.234', '1e3', 'abc', ''])('rechaza amount=%j en fíos y abonos', async (amount) => {
    await expect(pipe.transform({ clientId: CLIENT, amount, idempotencyKey: KEY }, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ clientId: CLIENT, amount, idempotencyKey: KEY }, body(CreatePaymentSchema))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rechaza montos numéricos (float): sólo strings decimales', async () => {
    await expect(pipe.transform({ clientId: CLIENT, amount: 12.5, idempotencyKey: KEY }, body(CreatePaymentSchema))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exige idempotencyKey UUID', async () => {
    await expect(pipe.transform({ clientId: CLIENT, amount: '1' }, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ clientId: CLIENT, amount: '1', idempotencyKey: 'x' }, body(CreatePaymentSchema))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('nunca acepta businessId en el body (el tenant sale del JWT)', async () => {
    const withTenant = { clientId: CLIENT, amount: '1', idempotencyKey: KEY, businessId: CLIENT };
    await expect(pipe.transform(withTenant, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform(withTenant, body(CreatePaymentSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ name: 'Ana', businessId: CLIENT }, body(CreateClientSchema))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fío: exactamente uno de clientId o newClient', async () => {
    await expect(pipe.transform({ amount: '1', idempotencyKey: KEY }, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ clientId: CLIENT, newClient: { name: 'Ana' }, amount: '1', idempotencyKey: KEY }, body(CreateFioSchema)),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ newClient: { name: 'Ana' }, amount: '120.50', idempotencyKey: KEY }, body(CreateFioSchema))).resolves.toMatchObject({
      newClient: { name: 'Ana' },
      amount: '120.50',
      origin: 'MANUAL',
    });
  });

  it('notas del fío: máximo 200 caracteres; dueDate AAAA-MM-DD', async () => {
    const base = { clientId: CLIENT, amount: '1', idempotencyKey: KEY };
    await expect(pipe.transform({ ...base, notes: 'x'.repeat(201) }, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ ...base, dueDate: '19/04/2024' }, body(CreateFioSchema))).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ ...base, notes: 'x'.repeat(200), dueDate: '2024-04-19' }, body(CreateFioSchema))).resolves.toBeTruthy();
  });

  it('abono: allowCreditBalance es false por defecto y método CASH', () => {
    expect(CreatePaymentSchema.parse({ clientId: CLIENT, amount: '1', idempotencyKey: KEY })).toMatchObject({
      allowCreditBalance: false,
      method: 'CASH',
    });
  });

  it('cliente: normaliza el teléfono y rechaza límites <= 0', () => {
    expect(CreateClientSchema.parse({ name: 'Ana', phoneCountryCode: '+52', phoneNumber: '+52 55-1234-5678' }).phoneNumber).toBe('5512345678');
    expect(CreateClientSchema.parse({ name: 'Ana', phoneNumber: '' })).toEqual({ name: 'Ana' });
    expect(CreateClientSchema.safeParse({ name: 'Ana', creditLimit: '0' }).success).toBe(false);
    expect(ClientListQuerySchema.parse({})).toEqual({ filter: 'ALL' });
    expect(ClientListQuerySchema.safeParse({ filter: 'RAROS' }).success).toBe(false);
  });
});

describe('computeDebtStatus (RF-04.2)', () => {
  const today = '2026-11-28';
  it.each([
    ['10.00', '2026-11-27', 'OVERDUE'],
    ['10.00', '2026-11-28', 'PENDING'],
    ['10.00', '2026-12-01', 'PENDING'],
    ['10.00', '2026-12-02', 'UP_TO_DATE'],
    ['0.00', '2026-11-01', 'UP_TO_DATE'],
    ['-30.00', null, 'UP_TO_DATE'],
  ] as const)('balance=%s vencimiento=%s -> %s (ventana 3 días)', (balance, oldestDueDate, expected) => {
    expect(computeDebtStatus({ balance, oldestDueDate }, today, 3)).toBe(expected);
  });
});

describe('Helpers monetarios sin float', () => {
  it('formatea según business.currency', () => {
    expect(formatMoney('1450', 'MXN', { withCode: true })).toBe('$1,450.00 MXN');
    expect(formatMoney('1450.5', 'Bs.')).toBe('Bs. 1.450,50');
    expect(formatMoney('120', 'USD', { signed: true })).toBe('+$120.00');
    expect(formatMoney('-50', 'MXN')).toBe('-$50.00');
  });

  it('mitad y resta exactas al centavo (0.1 + 0.2 no aplica)', () => {
    expect(halfAmount('1450.00')).toBe('725.00');
    expect(halfAmount('1450.01')).toBe('725.01');
    expect(subtractAmounts('0.30', '0.10')).toBe('0.20');
    expect(subtractAmounts('1450.00', '1500.00')).toBe('-50.00');
    expect(halfAmount('9999999999.99')).toBe('5000000000.00');
  });

  it('fin de mes', () => {
    expect(endOfMonthIso('2024-02-10')).toBe('2024-02-29');
    expect(endOfMonthIso('2026-12-31')).toBe('2026-12-31');
  });
});

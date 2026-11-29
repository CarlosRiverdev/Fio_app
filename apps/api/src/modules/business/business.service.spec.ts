import { BadRequestException, ConflictException, StandardSchemaValidationPipe } from '@nestjs/common';
import { CompleteOnboardingSchema, UpdateBusinessSchema } from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthService } from '../auth/auth.service.js';
import { BUSINESS_PROFILE_SELECT, toBusinessProfile } from './business.mapper.js';
import { BusinessService } from './business.service.js';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';

const onboardingDto = CompleteOnboardingSchema.parse({
  businessName: 'Abarrotes Don Pepe',
  ownerName: 'Carlos López',
  phoneCountryCode: '+591',
  phoneNumber: '+591 700-00000',
});

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: BUSINESS_ID,
    name: 'Abarrotes Don Pepe',
    ownerName: 'Carlos López',
    logoUrl: null,
    phoneCountryCode: '+591',
    phoneNumber: '70000000',
    currency: 'Bs.',
    timezone: 'America/La_Paz',
    defaultTermDays: 7,
    defaultCreditLimit: null as Prisma.Decimal | null,
    notifyBeforeDue: true,
    alertDaysBeforeDue: 3,
    dailyOverdueAlertEnabled: true,
    dailyAlertTime: '09:00',
    createdAt: new Date('2026-11-28T00:00:00Z'),
    updatedAt: new Date('2026-11-28T00:00:00Z'),
    ...overrides,
  };
}

function setup(opts: { existingBusinessId?: string | null; linkCount?: number } = {}) {
  const tx = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ businessId: opts.existingBusinessId ?? null, isActive: true }),
      updateMany: vi.fn().mockResolvedValue({ count: opts.linkCount ?? 1 }),
    },
    business: { create: vi.fn().mockResolvedValue({ id: BUSINESS_ID }) },
  };
  const prisma = {
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    business: {
      findUnique: vi.fn().mockResolvedValue(row()),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => row(data)),
    },
  };
  const session = { accessToken: 'a', refreshToken: 'r', user: { businessId: BUSINESS_ID }, business: row(), needsOnboarding: false };
  const auth = { issueSession: vi.fn().mockResolvedValue(session) };
  const service = new BusinessService(prisma as unknown as PrismaService, auth as unknown as AuthService);
  return { service, prisma, tx, auth, session };
}

describe('BusinessService.completeOnboarding', () => {
  it('crea el negocio y vincula al usuario dentro de la misma transacción y emite tokens nuevos', async () => {
    const { service, prisma, tx, auth, session } = setup();
    await expect(service.completeOnboarding(USER_ID, onboardingDto)).resolves.toBe(session);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.business.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Abarrotes Don Pepe', phoneNumber: '70000000', currency: 'Bs.', defaultTermDays: 7 }),
      }),
    );
    // Vínculo condicional: sólo si el usuario sigue sin negocio.
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: USER_ID, businessId: null },
      data: { businessId: BUSINESS_ID, role: 'OWNER' },
    });
    // Los tokens se emiten DESPUÉS de confirmar la transacción.
    expect(auth.issueSession).toHaveBeenCalledWith(USER_ID);
    expect(prisma.$transaction.mock.invocationCallOrder[0]!).toBeLessThan(auth.issueSession.mock.invocationCallOrder[0]!);
  });

  it('responde 409 si el usuario ya completó el onboarding (sin crear negocio)', async () => {
    const { service, tx, auth } = setup({ existingBusinessId: BUSINESS_ID });
    await expect(service.completeOnboarding(USER_ID, onboardingDto)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.business.create).not.toHaveBeenCalled();
    expect(auth.issueSession).not.toHaveBeenCalled();
  });

  it('responde 409 y revierte (throw dentro de la tx) si otra petición concurrente ganó', async () => {
    const { service, tx, auth } = setup({ linkCount: 0 });
    await expect(service.completeOnboarding(USER_ID, onboardingDto)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.business.create).toHaveBeenCalled(); // creado pero revertido por el throw en la tx
    expect(auth.issueSession).not.toHaveBeenCalled();
  });
});

describe('BusinessService.update — defaultCreditLimit', () => {
  it('persiste el límite como Prisma.Decimal exacto (nunca float) y lo serializa como string', async () => {
    const { service, prisma } = setup();
    const dto = UpdateBusinessSchema.parse({ defaultCreditLimit: '500.50', currency: 'USD', defaultTermDays: 30 });
    const out = await service.update(BUSINESS_ID, dto);
    const data = prisma.business.update.mock.calls[0]![0].data as { defaultCreditLimit: unknown };
    expect(data.defaultCreditLimit).toBeInstanceOf(Prisma.Decimal);
    expect((data.defaultCreditLimit as Prisma.Decimal).toFixed(2)).toBe('500.50');
    expect(out.defaultCreditLimit).toBe('500.50');
    expect(typeof out.defaultCreditLimit).toBe('string');
  });

  it('no pierde precisión en montos grandes', async () => {
    const { service, prisma } = setup();
    await service.update(BUSINESS_ID, UpdateBusinessSchema.parse({ defaultCreditLimit: '9999999999.99' }));
    const data = prisma.business.update.mock.calls[0]![0].data as { defaultCreditLimit: Prisma.Decimal };
    expect(data.defaultCreditLimit.toFixed(2)).toBe('9999999999.99');
  });

  it('null = sin límite', async () => {
    const { service, prisma } = setup();
    await service.update(BUSINESS_ID, UpdateBusinessSchema.parse({ defaultCreditLimit: null }));
    expect(prisma.business.update.mock.calls[0]![0].data).toEqual({ defaultCreditLimit: null });
  });

  it('filtra por el businessId recibido (del JWT) y usa la whitelist de columnas', async () => {
    const { service, prisma } = setup();
    await service.update(BUSINESS_ID, UpdateBusinessSchema.parse({ businessName: 'Nuevo' }));
    expect(prisma.business.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: BUSINESS_ID, isActive: true }, select: BUSINESS_PROFILE_SELECT }),
    );
  });
});

describe('BusinessService.update — preferencias de alertas (RF-06.1)', () => {
  it('persiste notifyBeforeDue, alertDaysBeforeDue, dailyOverdueAlertEnabled y dailyAlertTime', async () => {
    const { service, prisma } = setup();
    const dto = UpdateBusinessSchema.parse({ notifyBeforeDue: false, alertDaysBeforeDue: 1, dailyOverdueAlertEnabled: false, dailyAlertTime: '18:30' });
    const out = await service.update(BUSINESS_ID, dto);
    expect(prisma.business.update.mock.calls[0]![0].data).toEqual({
      notifyBeforeDue: false,
      alertDaysBeforeDue: 1,
      dailyOverdueAlertEnabled: false,
      dailyAlertTime: '18:30',
    });
    expect(out).toMatchObject({ notifyBeforeDue: false, alertDaysBeforeDue: 1, dailyOverdueAlertEnabled: false, dailyAlertTime: '18:30' });
  });

  it.each([{ alertDaysBeforeDue: 0 }, { alertDaysBeforeDue: 15 }, { alertDaysBeforeDue: 1.5 }, { dailyAlertTime: '9:00' }, { dailyAlertTime: '24:00' }, { notifyBeforeDue: 'yes' }])(
    'rechaza %o',
    (v) => {
      expect(UpdateBusinessSchema.safeParse(v).success).toBe(false);
    },
  );
});

describe('PATCH /business — validación (StandardSchemaValidationPipe)', () => {
  const pipe = new StandardSchemaValidationPipe();
  const meta = { type: 'body' as const, schema: UpdateBusinessSchema };

  it.each(['0', '0.00', '-5', '-0.01', '12.345', 'abc', '1e3'])('rechaza defaultCreditLimit=%s con 400', async (v) => {
    await expect(pipe.transform({ defaultCreditLimit: v }, meta)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rechaza un número (float) en vez de string decimal', async () => {
    await expect(pipe.transform({ defaultCreditLimit: 500.5 }, meta)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rechaza businessId en el body (el tenant sólo sale del JWT)', async () => {
    await expect(pipe.transform({ businessId: BUSINESS_ID, businessName: 'X Y' }, meta)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('acepta "500.50" y null', async () => {
    await expect(pipe.transform({ defaultCreditLimit: '500.50' }, meta)).resolves.toEqual({ defaultCreditLimit: '500.50' });
    await expect(pipe.transform({ defaultCreditLimit: null }, meta)).resolves.toEqual({ defaultCreditLimit: null });
  });
});

describe('Serialización del perfil — sin secretos', () => {
  it('la whitelist no incluye googleRefreshTokenEnc ni passwordHash', () => {
    expect(BUSINESS_PROFILE_SELECT).not.toHaveProperty('googleRefreshTokenEnc');
    expect(BUSINESS_PROFILE_SELECT).not.toHaveProperty('passwordHash');
    expect(BUSINESS_PROFILE_SELECT).not.toHaveProperty('googleAccountEmail');
  });

  it('GET usa la whitelist y la respuesta no filtra secretos aunque la fila los trajera', async () => {
    const { service, prisma } = setup();
    prisma.business.findUnique.mockResolvedValue(
      row({ googleRefreshTokenEnc: 'iv.tag.secret', passwordHash: 'argon', defaultCreditLimit: new Prisma.Decimal('100.5') }),
    );
    const out = await service.get(BUSINESS_ID);
    expect(prisma.business.findUnique).toHaveBeenCalledWith(expect.objectContaining({ select: BUSINESS_PROFILE_SELECT }));
    expect(out).not.toHaveProperty('googleRefreshTokenEnc');
    expect(out).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(out)).not.toContain('secret');
    expect(out.defaultCreditLimit).toBe('100.50');
  });

  it('toBusinessProfile normaliza la moneda CHAR(3)', () => {
    expect(toBusinessProfile(row({ currency: 'USD' }) as never).currency).toBe('USD');
  });
});

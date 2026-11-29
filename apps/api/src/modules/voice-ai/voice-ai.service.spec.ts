import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ParseVoiceRequestSchema, ParseVoiceResponseSchema, type ParseVoiceRequestInput } from '@fio/shared';
import type { Env } from '../../config/env.validation.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import {
  LlmInvalidOutputError,
  LlmProviderError,
  type LlmExtractInput,
  type LlmProvider,
} from './providers/llm-provider.interface.js';
import { VoiceAiService } from './voice-ai.service.js';

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';
const MARIA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PEDRO_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
// Viernes 27/11/2026, 10:00 en La Paz.
const NOW_ISO = '2026-11-27T10:00:00-04:00';

const decimal = (v: string) => ({ toFixed: () => v });

function makeBusiness(overrides: Record<string, unknown> = {}) {
  return {
    currency: 'BOB',
    timezone: 'America/La_Paz',
    defaultTermDays: 15,
    clients: [
      { id: MARIA_ID, name: 'María López', phoneCountryCode: '+591', phoneNumber: '70000001', balance: decimal('1500.00') },
      { id: PEDRO_ID, name: 'Pedro Ruiz', phoneCountryCode: null, phoneNumber: null, balance: decimal('0.00') },
    ],
    ...overrides,
  };
}

function setup(opts: { configured?: boolean; timeoutMs?: number; business?: unknown } = {}) {
  const extractIntent = vi.fn<(input: LlmExtractInput) => Promise<unknown>>();
  const llm: LlmProvider = {
    name: 'gemini',
    model: 'test-model',
    isConfigured: () => opts.configured ?? true,
    extractIntent,
  };
  const findFirst = vi.fn().mockResolvedValue(opts.business === undefined ? makeBusiness() : opts.business);
  const prisma = { business: { findFirst } } as unknown as PrismaService;
  const config = {
    get: vi.fn((key: keyof Env) => ({ LLM_TIMEOUT_MS: opts.timeoutMs ?? 5000 })[key as 'LLM_TIMEOUT_MS']),
  } as unknown as ConfigService<Env, true>;
  const service = new VoiceAiService(prisma, llm, config);
  const parse = (input: Partial<ParseVoiceRequestInput> & { transcript: string }) =>
    service.parse(BUSINESS_ID, ParseVoiceRequestSchema.parse({ nowIso: NOW_ISO, ...input }));
  return { service, extractIntent, findFirst, parse };
}

const llmOutput = (o: Record<string, unknown>) => ({
  confidence: 0.95,
  clientName: null,
  amount: null,
  dueDate: null,
  dueDaysOffset: null,
  paymentMethod: null,
  notes: null,
  missingFields: [],
  ...o,
});

describe('VoiceAiService.parse', () => {
  describe('los 4 intents', () => {
    it('CREATE_FIO: prellena monto exacto, cliente sugerido y vencimiento por dueDaysOffset', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(
        llmOutput({ intent: 'CREATE_FIO', clientName: 'María', amount: '150.50', dueDaysOffset: 15, notes: '2 panes' }),
      );

      const res = await parse({ transcript: 'Fíale a doña María ciento cincuenta con cincuenta para 15 días' });

      expect(ParseVoiceResponseSchema.parse(res)).toEqual(res); // contrato compartido
      expect(res.status).toBe('OK');
      expect(res.parsed?.amount).toBe('150.50');
      expect(typeof res.parsed?.amount).toBe('string');
      expect(res.parsed?.dueDate).toBe('2026-12-12');
      expect(res.suggestedClientId).toBe(MARIA_ID);
      expect(res.isNewClientSuggested).toBe(false);
      expect(res.matchedClients[0]).toMatchObject({ id: MARIA_ID, phone: '+59170000001', balance: '1500.00' });
      expect(res.requiresConfirmation).toBe(true);
      expect(res.fallbackReason).toBeNull();
    });

    it('CREATE_FIO sin plazo: usa Business.defaultTermDays', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(llmOutput({ intent: 'CREATE_FIO', clientName: 'Pedro Ruiz', amount: '20' }));

      const res = await parse({ transcript: 'Anótale 20 a Pedro Ruiz' });

      expect(res.parsed?.dueDate).toBe('2026-12-12');
      expect(res.parsed?.dueDaysOffset).toBeNull();
      // La UI no debe etiquetar como "Completado por IA" una fecha que no se dictó.
      expect(res.dueDateFromDefault).toBe(true);
    });

    it('CREATE_FIO con plazo dictado: dueDateFromDefault = false', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(llmOutput({ intent: 'CREATE_FIO', clientName: 'Pedro Ruiz', amount: '20', dueDaysOffset: 3 }));
      const res = await parse({ transcript: 'Anótale 20 a Pedro Ruiz para 3 días' });
      expect(res.parsed?.dueDate).toBe('2026-11-30');
      expect(res.dueDateFromDefault).toBe(false);
    });

    it('candidatos enriquecidos: teléfono separado, estado, vencimiento y plazo (sin 2da petición en la UI)', async () => {
      const business = makeBusiness({
        alertDaysBeforeDue: 3,
        clients: [
          {
            id: MARIA_ID,
            name: 'María López',
            phoneCountryCode: '+591',
            phoneNumber: '70000001',
            balance: decimal('1500.00'),
            oldestDueDate: new Date('2026-11-20T00:00:00Z'),
            termDays: 30,
          },
        ],
      });
      const { parse, extractIntent } = setup({ business });
      extractIntent.mockResolvedValue(llmOutput({ intent: 'QUERY_BALANCE', clientName: 'María' }));
      const res = await parse({ transcript: '¿Cuánto debe María?' });
      expect(ParseVoiceResponseSchema.parse(res)).toEqual(res);
      expect(res.matchedClients[0]).toEqual({
        id: MARIA_ID,
        name: 'María López',
        phone: '+59170000001',
        balance: '1500.00',
        score: expect.any(Number),
        phoneCountryCode: '+591',
        phoneNumber: '70000001',
        status: 'OVERDUE',
        oldestDueDate: '2026-11-20',
        termDays: 30,
      });
      expect(res.dueDateFromDefault).toBe(false);
    });

    it('REGISTER_PAYMENT: método de pago y monto con coma decimal normalizado sin redondeo', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(
        llmOutput({ intent: 'REGISTER_PAYMENT', clientName: 'Pedro', amount: '35,75', paymentMethod: 'TRANSFER_QR' }),
      );

      const res = await parse({ transcript: 'Pedro abonó 35,75 por QR' });

      expect(res.status).toBe('OK');
      expect(res.parsed).toMatchObject({ intent: 'REGISTER_PAYMENT', amount: '35.75', paymentMethod: 'TRANSFER_QR' });
      expect(res.parsed?.dueDate).toBeNull(); // sólo CREATE_FIO recibe vencimiento
      expect(res.suggestedClientId).toBe(PEDRO_ID);
    });

    it('SEND_REMINDER: sólo requiere cliente', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(llmOutput({ intent: 'SEND_REMINDER', clientName: 'Maria Lopez' }));

      const res = await parse({ transcript: 'Mándale un recordatorio a María López' });

      expect(res.status).toBe('OK');
      expect(res.parsed?.missingFields).toEqual([]);
      expect(res.suggestedClientId).toBe(MARIA_ID);
    });

    it('QUERY_BALANCE sin cliente (saldo total): sin matching', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(llmOutput({ intent: 'QUERY_BALANCE' }));

      const res = await parse({ transcript: '¿Cuánto me deben en total?' });

      expect(res.status).toBe('OK');
      expect(res.matchedClients).toEqual([]);
      expect(res.isNewClientSuggested).toBe(false);
    });
  });

  it('agrega a missingFields los requeridos que faltan', async () => {
    const { parse, extractIntent } = setup();
    extractIntent.mockResolvedValue(llmOutput({ intent: 'CREATE_FIO', clientName: 'Pedro', confidence: 0.7 }));

    const res = await parse({ transcript: 'Fíale a Pedro' });

    expect(res.parsed?.missingFields).toEqual(['amount']);
  });

  it('cliente dictado inexistente -> isNewClientSuggested', async () => {
    const { parse, extractIntent } = setup();
    extractIntent.mockResolvedValue(llmOutput({ intent: 'CREATE_FIO', clientName: 'Rosa Quispe', amount: '10' }));

    const res = await parse({ transcript: 'Fíale 10 a Rosa Quispe' });

    expect(res.isNewClientSuggested).toBe(true);
    expect(res.suggestedClientId).toBeNull();
  });

  it('aislamiento multi-tenant: consulta filtrada por businessId e isActive', async () => {
    const { parse, extractIntent, findFirst } = setup();
    extractIntent.mockResolvedValue(llmOutput({ intent: 'QUERY_BALANCE' }));

    await parse({ transcript: 'saldo total' });

    const args = findFirst.mock.calls[0]![0];
    expect(args.where).toEqual({ id: BUSINESS_ID, isActive: true });
    expect(args.select.clients.where).toEqual({ businessId: BUSINESS_ID, isActive: true });
  });

  it('inyecta fecha local, moneda y transcripción delimitada en el prompt', async () => {
    const { parse, extractIntent } = setup();
    extractIntent.mockResolvedValue(llmOutput({ intent: 'QUERY_BALANCE' }));

    await parse({ transcript: 'saldo   de\u0000 Pedro' });

    const { userPrompt, systemPrompt } = extractIntent.mock.calls[0]![0];
    expect(userPrompt).toContain('Hoy es viernes 2026-11-27 (zona horaria America/La_Paz)');
    expect(userPrompt).toContain('Moneda del negocio: BOB');
    expect(userPrompt).toContain('<transcripcion>\nsaldo de Pedro\n</transcripcion>');
    expect(systemPrompt).not.toContain('2026'); // prompt de sistema estático (cacheable)
  });

  describe('degradación elegante', () => {
    it('confianza < 0.6 -> LOW_CONFIDENCE conservando lo interpretado', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(
        llmOutput({ intent: 'CREATE_FIO', confidence: 0.4, clientName: 'María', amount: '100' }),
      );

      const res = await parse({ transcript: 'eh... María... cien creo' });

      expect(res.status).toBe('LOW_CONFIDENCE');
      expect(res.fallbackCode).toBe('LOW_CONFIDENCE');
      expect(res.fallbackReason).toBeTruthy();
      expect(res.parsed?.amount).toBe('100');
    });

    it('intent UNKNOWN -> LOW_CONFIDENCE', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockResolvedValue(llmOutput({ intent: 'UNKNOWN', confidence: 0.9 }));

      const res = await parse({ transcript: 'qué lindo día' });

      expect(res.status).toBe('LOW_CONFIDENCE');
      expect(res.fallbackCode).toBe('UNKNOWN_INTENT');
    });

    it.each([
      ['JSON malformado del proveedor', () => Promise.reject(new LlmInvalidOutputError('JSON malformado'))],
      ['monto con 3 decimales (no se redondea)', () => Promise.resolve(llmOutput({ intent: 'CREATE_FIO', amount: '150.505' }))],
      ['intent fuera del enum', () => Promise.resolve(llmOutput({ intent: 'DELETE_ALL' }))],
      ['respuesta que no es objeto', () => Promise.resolve('lo siento, no entendí')],
    ])('%s -> LOW_CONFIDENCE sin lanzar', async (_label, impl) => {
      const { parse, extractIntent } = setup();
      extractIntent.mockImplementation(impl);

      const res = await parse({ transcript: 'Fíale 150 a María' });

      expect(res.status).toBe('LOW_CONFIDENCE');
      expect(res.fallbackCode).toBe('LLM_INVALID_OUTPUT');
      expect(res.parsed).toBeNull();
      expect(res.transcript).toBe('Fíale 150 a María');
    });

    it('timeout -> UNAVAILABLE y aborta la petición al proveedor', async () => {
      const { parse, extractIntent } = setup({ timeoutMs: 30 });
      let signal: AbortSignal | undefined;
      extractIntent.mockImplementation((input) => {
        signal = input.signal;
        return new Promise(() => {}); // nunca responde
      });

      const res = await parse({ transcript: 'Fíale 150 a María' });

      expect(res.status).toBe('UNAVAILABLE');
      expect(res.fallbackCode).toBe('LLM_TIMEOUT');
      expect(res.fallbackReason).toMatch(/formulario manualmente/);
      expect(res.transcript).toBe('Fíale 150 a María');
      expect(signal?.aborted).toBe(true);
    });

    it('fallo de red / HTTP del proveedor -> UNAVAILABLE', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockRejectedValue(new LlmProviderError('Gemini HTTP 503', 503));

      const res = await parse({ transcript: 'Fíale 150 a María' });

      expect(res.status).toBe('UNAVAILABLE');
      expect(res.fallbackCode).toBe('LLM_PROVIDER_ERROR');
      expect(ParseVoiceResponseSchema.safeParse(res).success).toBe(true);
    });

    it('error inesperado (TypeError) -> UNAVAILABLE, nunca 500', async () => {
      const { parse, extractIntent } = setup();
      extractIntent.mockRejectedValue(new TypeError('fetch failed'));

      await expect(parse({ transcript: 'Fíale 150 a María' })).resolves.toMatchObject({ status: 'UNAVAILABLE' });
    });

    it('sin LLM_API_KEY -> UNAVAILABLE sin tocar BD ni LLM', async () => {
      const { parse, extractIntent, findFirst } = setup({ configured: false });

      const res = await parse({ transcript: 'Fíale 150 a María' });

      expect(res.status).toBe('UNAVAILABLE');
      expect(res.fallbackCode).toBe('LLM_NOT_CONFIGURED');
      expect(extractIntent).not.toHaveBeenCalled();
      expect(findFirst).not.toHaveBeenCalled();
    });
  });

  it('negocio inexistente o inactivo -> 404', async () => {
    const { parse } = setup({ business: null });
    await expect(parse({ transcript: 'saldo total' })).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ParseVoiceRequestSchema', () => {
  it('sanitiza y limita la longitud (abuso de tokens)', () => {
    expect(ParseVoiceRequestSchema.parse({ transcript: '  hola\n\n  mundo ' }).transcript).toBe('hola mundo');
    expect(ParseVoiceRequestSchema.safeParse({ transcript: 'a' }).success).toBe(false);
    expect(ParseVoiceRequestSchema.safeParse({ transcript: 'x'.repeat(501) }).success).toBe(false);
    expect(ParseVoiceRequestSchema.safeParse({ transcript: 'hola', timezone: 'Marte/Olympus' }).success).toBe(false);
    expect(ParseVoiceRequestSchema.safeParse({ transcript: 'hola', timezone: '-04:00' }).success).toBe(true);
  });
});

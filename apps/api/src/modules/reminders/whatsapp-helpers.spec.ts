import {
  CreateReminderLogSchema,
  DEFAULT_WHATSAPP_TEMPLATES,
  UpdateWhatsappTemplateSchema,
  buildWhatsappUrl,
  formatDueDateEs,
  recommendedToneFor,
  renderWhatsappTemplate,
} from '@fio/shared';
import { reminderPriority } from './reminders.service.js';

describe('renderWhatsappTemplate (RF-06.2)', () => {
  const vars = { clientName: 'María Rodríguez', businessName: 'Abarrotes Don Pepe', amount: '1450', currency: 'MXN', dueDate: '2026-11-25', overdueDays: 3 };

  it('sustituye {cliente} (primer nombre), {negocio}, {monto} con formatMoney, {fecha} y {dias_retraso}', () => {
    expect(renderWhatsappTemplate('Hola {cliente}, de {negocio}: {monto} desde el {fecha} ({dias_retraso} días)', vars)).toBe(
      'Hola María, de Abarrotes Don Pepe: $1,450.00 desde el 25 de noviembre (3 días)',
    );
  });

  it('usa el formato de la moneda del negocio (Bs.)', () => {
    expect(renderWhatsappTemplate('{monto}', { ...vars, currency: 'Bs.', amount: '1450.00' })).toBe('Bs. 1.450,00');
  });

  it('tolera {{var}} y mayúsculas; deja intacto el texto desconocido', () => {
    expect(renderWhatsappTemplate('{{Cliente}} {otro}', vars)).toBe('María {otro}');
  });

  it('las 3 plantillas por defecto no dejan placeholders sin sustituir', () => {
    for (const body of Object.values(DEFAULT_WHATSAPP_TEMPLATES)) {
      expect(renderWhatsappTemplate(body, vars)).not.toMatch(/\{[a-z_]+\}/i);
    }
  });

  it('formatDueDateEs', () => {
    expect(formatDueDateEs('2026-01-05')).toBe('5 de enero');
    expect(formatDueDateEs(null)).toBe('sin fecha');
  });
});

describe('buildWhatsappUrl (CA-02)', () => {
  it('+591 7740-4794 → https://wa.me/59177404794 con el texto codificado', () => {
    const msg = renderWhatsappTemplate(DEFAULT_WHATSAPP_TEMPLATES.URGENT, {
      clientName: 'María Rodríguez',
      businessName: 'Abarrotes Don Pepe',
      amount: '1450.00',
      currency: 'Bs.',
      dueDate: '2026-11-25',
      overdueDays: 3,
    });
    const url = buildWhatsappUrl('+591', '7740-4794', msg)!;
    expect(url.startsWith('https://wa.me/59177404794?text=')).toBe(true);
    const text = decodeURIComponent(url.split('?text=')[1]!);
    expect(text).toBe(msg);
    expect(text).toContain('Bs. 1.450,00');
    expect(url).not.toMatch(/[ +]/);
  });

  it('número completo internacional no duplica el código de país', () => {
    expect(buildWhatsappUrl('+591', '+591 7740-4794', 'x')).toBe('https://wa.me/59177404794?text=x');
    expect(buildWhatsappUrl(null, '+591 7740-4794', 'x')).toBe('https://wa.me/59177404794?text=x');
  });

  it('codifica caracteres especiales (&, ?, saltos de línea, emojis)', () => {
    expect(buildWhatsappUrl('+52', '55 1234 5678', 'a&b?\n👋')).toBe(`https://wa.me/525512345678?text=${encodeURIComponent('a&b?\n👋')}`);
  });

  it('sin teléfono devuelve null', () => {
    expect(buildWhatsappUrl('+591', null, 'x')).toBeNull();
    expect(buildWhatsappUrl('+591', ' - ', 'x')).toBeNull();
  });
});

describe('Validación de plantillas y log', () => {
  it('body entre 10 y 600 caracteres, o reset: true', () => {
    expect(UpdateWhatsappTemplateSchema.safeParse({ body: 'corto' }).success).toBe(false);
    expect(UpdateWhatsappTemplateSchema.safeParse({ body: 'x'.repeat(601) }).success).toBe(false);
    expect(UpdateWhatsappTemplateSchema.safeParse({ body: 'Hola {cliente}, paga.' }).success).toBe(true);
    expect(UpdateWhatsappTemplateSchema.safeParse({ reset: true }).success).toBe(true);
    expect(UpdateWhatsappTemplateSchema.safeParse({ reset: false }).success).toBe(false);
    expect(UpdateWhatsappTemplateSchema.safeParse({ body: 'Hola {cliente}, paga.', businessId: 'x' }).success).toBe(false);
  });
  it('log exige clientId uuid y tono válido', () => {
    expect(CreateReminderLogSchema.safeParse({ clientId: 'nope', tone: 'URGENT', messagePreview: 'hola' }).success).toBe(false);
    expect(CreateReminderLogSchema.safeParse({ clientId: crypto.randomUUID(), tone: 'LOUD', messagePreview: 'hola' }).success).toBe(false);
  });
});

describe('Prioridad y tono recomendado', () => {
  const T = '2026-11-28';
  it.each([
    ['2026-11-27', 'OVERDUE', 'URGENT'],
    [T, 'DUE_TODAY', 'DUE_TODAY'],
    ['2026-11-30', 'UPCOMING', 'FRIENDLY'],
    ['2026-12-20', 'UP_TO_DATE', 'FRIENDLY'],
    [null, 'UP_TO_DATE', 'FRIENDLY'],
  ] as const)('%s → %s / %s', (due, priority, tone) => {
    const p = reminderPriority(due, T, 3);
    expect(p).toBe(priority);
    expect(recommendedToneFor(p)).toBe(tone);
  });
});

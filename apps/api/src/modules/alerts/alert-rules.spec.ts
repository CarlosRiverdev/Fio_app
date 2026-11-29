import { AlertListQuerySchema } from '@fio/shared';
import { compareAlerts, computeDesiredAlerts, diffDaysIso, upcomingHorizon } from './alert-rules.js';
import { inDailyWindow, localHhMm } from './alerts.scheduler.js';

const TODAY = '2026-11-28';
const row = (clientId: string, dueDate: string, amount: string) => ({ clientId, dueDate, amount });

describe('computeDesiredAlerts (RF-06.1)', () => {
  const horizon = upcomingHorizon(TODAY, true, 3); // 2026-12-01

  it('genera DUE_TODAY, OVERDUE (días y saldo vencido exactos) y UPCOMING; ignora lo lejano', () => {
    const out = computeDesiredAlerts(
      [
        row('carlos', TODAY, '820.00'),
        row('maria', '2026-11-25', '1000.00'),
        row('maria', '2026-11-27', '450.00'),
        row('maria', '2026-12-10', '99.00'), // vigente: no suma al vencido
        row('ana', '2026-11-30', '450.00'),
        row('ana', '2026-12-01', '100.00'),
        row('luis', '2026-12-05', '600.00'), // fuera de la ventana
      ],
      TODAY,
      horizon,
    );
    expect(out).toEqual([
      { clientId: 'carlos', type: 'DUE_TODAY', referenceDate: TODAY, amount: '820.00', overdueDays: 0 },
      { clientId: 'maria', type: 'OVERDUE', referenceDate: '2026-11-25', amount: '1450.00', overdueDays: 3 },
      { clientId: 'ana', type: 'UPCOMING', referenceDate: '2026-11-30', amount: '450.00', overdueDays: 0 },
    ]);
  });

  it('una sola alerta por cliente: OVERDUE gana a DUE_TODAY y éste a UPCOMING', () => {
    const out = computeDesiredAlerts([row('x', '2026-11-20', '10.00'), row('x', TODAY, '5.00'), row('x', '2026-11-29', '1.00')], TODAY, horizon);
    expect(out.map((a) => a.type)).toEqual(['OVERDUE']);
    const out2 = computeDesiredAlerts([row('y', TODAY, '5.00'), row('y', '2026-11-29', '1.00')], TODAY, horizon);
    expect(out2.map((a) => a.type)).toEqual(['DUE_TODAY']);
  });

  it('sin notifyBeforeDue no hay UPCOMING; anticipación 1 día sólo incluye mañana', () => {
    expect(upcomingHorizon(TODAY, false, 3)).toBeNull();
    expect(computeDesiredAlerts([row('a', '2026-11-30', '1.00')], TODAY, null)).toEqual([]);
    const h1 = upcomingHorizon(TODAY, true, 1);
    expect(computeDesiredAlerts([row('a', '2026-11-30', '1.00'), row('b', '2026-11-29', '2.00')], TODAY, h1).map((a) => a.clientId)).toEqual(['b']);
  });

  it('suma exacta en centavos (sin float) e ignora montos en cero', () => {
    const out = computeDesiredAlerts([row('a', '2026-11-01', '0.10'), row('a', '2026-11-02', '0.20'), row('b', '2026-11-01', '0.00')], TODAY, horizon);
    expect(out).toEqual([{ clientId: 'a', type: 'OVERDUE', referenceDate: '2026-11-01', amount: '0.30', overdueDays: 27 }]);
  });

  it('diffDaysIso cruza meses y años', () => {
    expect(diffDaysIso('2026-12-30', '2027-01-02')).toBe(3);
  });
});

describe('compareAlerts', () => {
  it('ordena DUE_TODAY → OVERDUE (más atraso primero) → UPCOMING (más cercano primero)', () => {
    const items = [
      { id: 'u2', type: 'UPCOMING' as const, overdueDays: 0, dueDate: '2026-12-01', amount: '1.00' },
      { id: 'o1', type: 'OVERDUE' as const, overdueDays: 1, dueDate: '2026-11-27', amount: '1.00' },
      { id: 'u1', type: 'UPCOMING' as const, overdueDays: 0, dueDate: '2026-11-29', amount: '1.00' },
      { id: 'd', type: 'DUE_TODAY' as const, overdueDays: 0, dueDate: TODAY, amount: '1.00' },
      { id: 'o9', type: 'OVERDUE' as const, overdueDays: 9, dueDate: '2026-11-19', amount: '1.00' },
    ];
    expect(items.sort(compareAlerts).map((i) => i.id)).toEqual(['d', 'o9', 'o1', 'u1', 'u2']);
  });
});

describe('AlertListQuerySchema', () => {
  it('filtro por defecto ALL; rechaza desconocidos', () => {
    expect(AlertListQuerySchema.parse({})).toEqual({ filter: 'ALL' });
    expect(AlertListQuerySchema.parse({ filter: 'DUE' })).toEqual({ filter: 'DUE' });
    expect(AlertListQuerySchema.safeParse({ filter: 'PENDING' }).success).toBe(false);
  });
});

describe('Cron diario (dailyAlertTime)', () => {
  it('localHhMm respeta la zona del negocio', () => {
    expect(localHhMm(new Date('2026-11-28T13:05:00Z'), 'America/La_Paz')).toBe('09:05');
  });
  it('ventana de 15 minutos desde la hora configurada', () => {
    expect(inDailyWindow('09:00', '09:00', 15)).toBe(true);
    expect(inDailyWindow('09:14', '09:00', 15)).toBe(true);
    expect(inDailyWindow('09:15', '09:00', 15)).toBe(false);
    expect(inDailyWindow('08:59', '09:00', 15)).toBe(false);
  });
});

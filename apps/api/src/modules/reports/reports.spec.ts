import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ReportsQuerySchema, UpdateBusinessSchema, deltaPct, formatMonthLabel, toCents } from '@fio/shared';
import { backupFileName } from '../backup/backup.service.js';
import { resolveDriveRedirectUri } from '../backup/drive.provider.js';
import { DriveStateService } from '../backup/drive-state.service.js';
import { csvAmount, csvField, dmy } from './export.service.js';
import { lastMonthsSeries, mondayOf, monthSeries, previousMonth, sumRange, weekSeries } from './reports.service.js';

const daily = (entries: Record<string, [string, string]>) =>
  new Map(Object.entries(entries).map(([d, [f, p]]) => [d, { fios: toCents(f), payments: toCents(p) }]));

describe('Reportes — helpers de periodo y serie (RF-07.1)', () => {
  it('mondayOf: semana lunes a domingo', () => {
    expect(mondayOf('2026-11-15')).toBe('2026-11-09'); // domingo
    expect(mondayOf('2026-11-09')).toBe('2026-11-09'); // lunes
    expect(mondayOf('2026-12-02')).toBe('2026-11-30'); // cruza de mes
  });

  it('previousMonth cruza el año', () => {
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(previousMonth('2026-11')).toBe('2026-10');
  });

  it('month: 4 semanas en febrero normal, 5 en meses de 29-31 días; no pierde centavos', () => {
    expect(monthSeries(new Map(), '2026-02').map((p) => p.label)).toEqual(['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4']);
    const d = daily({ '2026-11-01': ['0.01', '0.00'], '2026-11-07': ['0.02', '1.00'], '2026-11-08': ['10.00', '0.00'], '2026-11-30': ['0.33', '0.10'] });
    const s = monthSeries(d, '2026-11');
    expect(s.map((p) => [p.label, p.fios, p.payments])).toEqual([
      ['Sem 1', '0.03', '1.00'],
      ['Sem 2', '10.00', '0.00'],
      ['Sem 3', '0.00', '0.00'],
      ['Sem 4', '0.00', '0.00'],
      ['Sem 5', '0.33', '0.10'],
    ]);
    const total = s.reduce((a, p) => a + toCents(p.fios), 0n);
    expect(total).toBe(sumRange(d, { from: '2026-11-01', to: '2026-11-30' }).fios);
  });

  it('week: 7 barras Lun..Dom', () => {
    const s = weekSeries(daily({ '2026-11-10': ['5.00', '2.50'] }), '2026-11-09');
    expect(s.map((p) => p.label)).toEqual(['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']);
    expect(s[1]).toEqual({ label: 'Mar', fios: '5.00', payments: '2.50' });
  });

  it('all: últimos 6 meses incluido el actual, cruzando el año', () => {
    expect(lastMonthsSeries(new Map(), '2026-02').map((p) => p.label)).toEqual(['Sep', 'Oct', 'Nov', 'Dic', 'Ene', 'Feb']);
  });

  it('deltaPct: entero, negativo, y null si el anterior es 0.00 (nunca Infinity/NaN)', () => {
    expect(deltaPct(toCents('112.00'), toCents('100.00'))).toBe(12);
    expect(deltaPct(toCents('95.00'), toCents('100.00'))).toBe(-5);
    expect(deltaPct(toCents('10.00'), 0n)).toBeNull();
    expect(deltaPct(0n, 0n)).toBeNull();
    expect(deltaPct(toCents('0.00'), toCents('50.00'))).toBe(-100);
  });

  it('formatMonthLabel y validación de query', () => {
    expect(formatMonthLabel('2026-11')).toBe('Nov 2026');
    expect(ReportsQuerySchema.parse({})).toEqual({ period: 'month' });
    expect(ReportsQuerySchema.safeParse({ period: 'year' }).success).toBe(false);
    expect(ReportsQuerySchema.safeParse({ period: 'month', month: '2026-13' }).success).toBe(false);
  });
});

describe('Exportación — formato CSV', () => {
  it('escapa separadores/comillas y neutraliza fórmulas (CSV injection)', () => {
    expect(csvField('Peña; "La Esquina"')).toBe('"Peña; ""La Esquina"""');
    expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvField('+591 7000')).toBe("'+591 7000");
    expect(csvField('Ana')).toBe('Ana');
  });
  it('montos: coma decimal para Bs., punto para MXN/USD; fechas dd/mm/aaaa', () => {
    expect(csvAmount('1450.00', 'Bs.')).toBe('1450,00');
    expect(csvAmount('1450.00', 'MXN')).toBe('1450.00');
    expect(dmy('2026-11-28')).toBe('28/11/2026');
    expect(dmy(null)).toBe('');
  });
});

describe('Respaldo — helpers', () => {
  it('nombre de archivo en hora local del negocio', () => {
    expect(backupFileName(new Date('2026-11-29T01:45:00Z'), 'America/La_Paz')).toBe('fio-backup-2026-11-28-2145.json');
  });
  it('redirect URI de Drive: explícita o derivada del origen del login', () => {
    expect(resolveDriveRedirectUri({ GOOGLE_AUTH_REDIRECT_URI: 'https://api.fio.app/api/auth/google/callback' })).toBe(
      'https://api.fio.app/api/backup/google/callback',
    );
    expect(resolveDriveRedirectUri({ GOOGLE_DRIVE_REDIRECT_URI: 'https://x.dev/cb', GOOGLE_AUTH_REDIRECT_URI: 'https://y.dev/a' })).toBe('https://x.dev/cb');
  });
});

describe('DriveStateService (state firmado del OAuth de Drive)', () => {
  const config = { get: () => Buffer.alloc(32, 7).toString('base64') } as unknown as ConfigService<never, true>;
  const payload = { businessId: '11111111-1111-4111-8111-111111111111', userId: '22222222-2222-4222-8222-222222222222', platform: 'web' as const };

  it('firma y verifica una sola vez (anti-replay)', () => {
    const svc = new DriveStateService(config);
    const st = svc.sign(payload);
    expect(svc.verify(st)).toEqual(payload);
    expect(() => svc.verify(st)).toThrow(BadRequestException);
  });

  it('rechaza state alterado (otro businessId), con otra clave o expirado', () => {
    const svc = new DriveStateService(config);
    const st = svc.sign(payload);
    const [body, mac] = st.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), b: 'otro' })).toString('base64url');
    expect(() => svc.verify(`${forged}.${mac}`)).toThrow(BadRequestException);
    const other = new DriveStateService({ get: () => Buffer.alloc(32, 9).toString('base64') } as unknown as ConfigService<never, true>);
    expect(() => other.verify(svc.sign(payload))).toThrow(BadRequestException);
    expect(() => svc.verify(svc.sign(payload, Date.now() - 11 * 60_000))).toThrow(/expiró/);
    expect(() => svc.verify(undefined)).toThrow(BadRequestException);
  });
});

describe('PATCH /business — zona horaria', () => {
  it('acepta IANA válida y rechaza inventadas u offsets', () => {
    expect(UpdateBusinessSchema.safeParse({ timezone: 'America/Mexico_City' }).success).toBe(true);
    expect(UpdateBusinessSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(UpdateBusinessSchema.safeParse({ timezone: '-04:00' }).success).toBe(false);
  });
});

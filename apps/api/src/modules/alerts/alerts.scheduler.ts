import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isValidTimeZone, localIsoDate } from '@fio/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AlertsService } from './alerts.service.js';

/** "HH:mm" local de `now` en la zona `timeZone`. */
export function localHhMm(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

/** ¿`hhmm` cae en la ventana [target, target + windowMin) del mismo día? */
export function inDailyWindow(hhmm: string, target: string, windowMin: number): boolean {
  const toMin = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  const d = toMin(hhmm) - toMin(target);
  return d >= 0 && d < windowMin;
}

const WINDOW_MIN = 15;

/**
 * Refresco diario de alertas (RF-06.1): cada 15 min sincroniza los negocios cuya
 * `dailyAlertTime` local acaba de llegar. Así las alertas OVERDUE/DUE_TODAY ya
 * están creadas (con su "hace X horas") aunque nadie abra la app. La sincronización
 * es idempotente, por lo que correr dos veces o en dos instancias es inocuo.
 * El aviso al teléfono lo hace la app con notificaciones locales (Capacitor).
 */
@Injectable()
export class AlertsScheduler {
  private readonly logger = new Logger(AlertsScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  @Cron('*/15 * * * *', { name: 'daily-collection-alerts' })
  async run(now = new Date()): Promise<number> {
    const businesses = await this.prisma.business.findMany({
      where: { isActive: true, dailyOverdueAlertEnabled: true },
      select: { id: true, timezone: true, dailyAlertTime: true },
    });
    let synced = 0;
    for (const b of businesses) {
      const tz = isValidTimeZone(b.timezone) ? b.timezone : 'America/La_Paz';
      if (!inDailyWindow(localHhMm(now, tz), b.dailyAlertTime, WINDOW_MIN)) continue;
      try {
        await this.alerts.sync(b.id, now);
        synced++;
      } catch (e) {
        this.logger.warn(`No se pudo sincronizar alertas de ${b.id} (${localIsoDate(now, tz)}): ${(e as Error).message}`);
      }
    }
    return synced;
  }
}

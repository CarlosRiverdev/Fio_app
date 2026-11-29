import { ALERT_TYPE_RANK, addDaysIso, fromCents, toCents, type AlertType } from '@fio/shared';

/** Pendiente de fíos abiertos de un cliente agrupado por fecha de vencimiento. */
export interface DueRow {
  clientId: string;
  /** YYYY-MM-DD */
  dueDate: string;
  /** Suma de Fio.balance para esa fecha ("820.00"). */
  amount: string;
}

export interface DesiredAlert {
  clientId: string;
  type: AlertType;
  /** Vencimiento que origina la alerta (clave de idempotencia). */
  referenceDate: string;
  amount: string;
  overdueDays: number;
}

/** Días de calendario entre dos fechas YYYY-MM-DD (b - a). */
export function diffDaysIso(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Último día que dispara alertas UPCOMING; null si `notifyBeforeDue` está apagado. */
export function upcomingHorizon(today: string, notifyBeforeDue: boolean, alertDaysBeforeDue: number): string | null {
  return notifyBeforeDue && alertDaysBeforeDue > 0 ? addDaysIso(today, alertDaysBeforeDue) : null;
}

const sum = (rows: DueRow[]) => fromCents(rows.reduce((acc, r) => acc + toCents(r.amount), 0n));

/**
 * Reglas de alertas (RF-06.1), puras y deterministas. UNA alerta por cliente,
 * la más grave:
 *  - OVERDUE: tiene fíos con vencimiento < hoy. Monto = saldo vencido exacto;
 *    días = hoy - vencimiento más antiguo; referencia = vencimiento más antiguo.
 *  - DUE_TODAY: sin atrasos y algo vence hoy. Monto = lo que vence hoy.
 *  - UPCOMING: sin atrasos ni vencimientos hoy y su próximo vencimiento cae en
 *    (hoy, horizonte]. Monto = lo que vence en esa fecha.
 * Las filas ya vienen filtradas (cliente activo con saldo > 0, fío abierto).
 */
export function computeDesiredAlerts(rows: DueRow[], today: string, horizon: string | null): DesiredAlert[] {
  const byClient = new Map<string, DueRow[]>();
  for (const r of rows) {
    if (toCents(r.amount) <= 0n) continue;
    const list = byClient.get(r.clientId) ?? [];
    list.push(r);
    byClient.set(r.clientId, list);
  }

  const out: DesiredAlert[] = [];
  for (const [clientId, list] of byClient) {
    const overdue = list.filter((r) => r.dueDate < today);
    if (overdue.length > 0) {
      const oldest = overdue.reduce((m, r) => (r.dueDate < m ? r.dueDate : m), overdue[0]!.dueDate);
      out.push({ clientId, type: 'OVERDUE', referenceDate: oldest, amount: sum(overdue), overdueDays: diffDaysIso(oldest, today) });
      continue;
    }
    const dueToday = list.filter((r) => r.dueDate === today);
    if (dueToday.length > 0) {
      out.push({ clientId, type: 'DUE_TODAY', referenceDate: today, amount: sum(dueToday), overdueDays: 0 });
      continue;
    }
    if (!horizon) continue;
    const upcoming = list.filter((r) => r.dueDate > today && r.dueDate <= horizon);
    if (upcoming.length === 0) continue;
    const next = upcoming.reduce((m, r) => (r.dueDate < m ? r.dueDate : m), upcoming[0]!.dueDate);
    out.push({ clientId, type: 'UPCOMING', referenceDate: next, amount: sum(upcoming.filter((r) => r.dueDate === next)), overdueDays: 0 });
  }
  return out;
}

/** Orden de urgencia: DUE_TODAY → OVERDUE (más días primero) → UPCOMING (más cercano primero); empate: mayor monto. */
export function compareAlerts(
  a: { type: AlertType; overdueDays: number; dueDate: string; amount: string },
  b: { type: AlertType; overdueDays: number; dueDate: string; amount: string },
): number {
  return (
    ALERT_TYPE_RANK[a.type] - ALERT_TYPE_RANK[b.type] ||
    b.overdueDays - a.overdueDays ||
    a.dueDate.localeCompare(b.dueDate) ||
    Number(toCents(b.amount) - toCents(a.amount))
  );
}

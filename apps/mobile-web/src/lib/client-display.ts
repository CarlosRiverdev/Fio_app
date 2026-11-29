import { DebtStatus } from '@fio/shared'

export const STATUS_META: Record<DebtStatus, { label: string; badge: string; amount: string }> = {
  [DebtStatus.OVERDUE]: { label: 'Vencido', badge: 'bg-red-50 text-red-600', amount: 'text-red-600' },
  [DebtStatus.PENDING]: { label: 'Pendiente', badge: 'bg-amber-50 text-amber-600', amount: 'text-amber-600' },
  [DebtStatus.UP_TO_DATE]: { label: 'Al corriente', badge: 'bg-slate-100 text-slate-600', amount: 'text-slate-700' },
}

/** Color del monto: saldo a favor (negativo) en verde; si no, según estado. */
export function amountColor(status: DebtStatus, balance: string): string {
  return balance.startsWith('-') ? 'text-emerald-600' : STATUS_META[status].amount
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? `${parts[0]![0]}${parts[parts.length - 1]![0]}` : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

/** Etiquetas de método de pago. */
export const METHOD_LABEL = { CASH: 'Efectivo', TRANSFER_QR: 'Transferencia / QR', OTHER: 'Otro' } as const

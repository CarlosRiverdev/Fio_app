import { formatMoney } from '@fio/shared'
import { formatIsoDate } from '@/lib/dates'

/**
 * Mensaje básico de recordatorio para WhatsApp. Punto de enchufe de las
 * plantillas configurables de la Etapa 5 (WhatsappTemplate).
 */
export function buildReminderText(opts: {
  clientName: string
  balance: string
  currency: string
  businessName: string
  oldestDueDate: string | null
  today: string
}): string {
  const first = opts.clientName.trim().split(/\s+/)[0] ?? opts.clientName
  const amount = formatMoney(opts.balance, opts.currency, { withCode: true })
  const due = opts.oldestDueDate
    ? opts.oldestDueDate < opts.today
      ? ` que venció el ${formatIsoDate(opts.oldestDueDate)}`
      : opts.oldestDueDate === opts.today
        ? ' que vence hoy'
        : ` que vence el ${formatIsoDate(opts.oldestDueDate)}`
    : ''
  return `Hola ${first} 👋, te recordamos que tienes un saldo pendiente de ${amount}${due} en ${opts.businessName}. ¡Gracias por tu preferencia!`
}

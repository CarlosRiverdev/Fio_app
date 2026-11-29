import {
  DEFAULT_WHATSAPP_TEMPLATES,
  renderWhatsappTemplate,
  type BulkReminderCandidate,
  type ClientStatement,
  type WhatsappTemplate,
  type WhatsappTemplateTone,
} from '@fio/shared'

/** Texto de la plantilla del negocio para un tono (o la de fábrica si aún no cargó). */
export function templateBody(templates: WhatsappTemplate[] | null, tone: WhatsappTemplateTone): string {
  return templates?.find((t) => t.tone === tone)?.body ?? DEFAULT_WHATSAPP_TEMPLATES[tone]
}

/** Mensaje final para un cliente: {monto} = saldo total pendiente, {fecha} = vencimiento más antiguo. */
export function renderReminder(body: string, c: BulkReminderCandidate, opts: { businessName: string; currency: string }): string {
  return renderWhatsappTemplate(body, {
    clientName: c.name,
    businessName: opts.businessName,
    amount: c.balance.startsWith('-') ? '0.00' : c.balance,
    currency: opts.currency,
    dueDate: c.oldestDueDate,
    overdueDays: c.overdueDays,
  })
}

/** Cliente sin deuda (no aparece en /reminders/candidates) abierto desde su ficha o por voz. */
export function candidateFromStatement(s: ClientStatement, today: string): BulkReminderCandidate {
  const c = s.client
  const due = c.oldestDueDate
  const priority = !due || c.balance.startsWith('-') || !/[1-9]/.test(c.balance) ? 'UP_TO_DATE' : due < today ? 'OVERDUE' : due === today ? 'DUE_TODAY' : c.status === 'PENDING' ? 'UPCOMING' : 'UP_TO_DATE'
  const overdueDays = priority === 'OVERDUE' && due ? Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000) : 0
  return {
    clientId: c.id,
    name: c.name,
    phoneCountryCode: c.phoneCountryCode,
    phoneNumber: c.phoneNumber,
    hasPhone: Boolean(c.phoneNumber),
    balance: c.balance,
    overdueAmount: '0.00',
    status: c.status,
    priority,
    recommendedTone: priority === 'OVERDUE' ? 'URGENT' : priority === 'DUE_TODAY' ? 'DUE_TODAY' : 'FRIENDLY',
    overdueDays,
    oldestDueDate: due,
    lastRemindedAt: null,
    remindedToday: false,
  }
}

/**
 * Mensaje de recordatorio rápido (Home/voz) con la plantilla de fábrica del tono
 * recomendado. El flujo completo y editable vive en /reminders.
 */
export function buildReminderText(opts: {
  clientName: string
  balance: string
  currency: string
  businessName: string
  oldestDueDate: string | null
  today: string
}): string {
  const due = opts.oldestDueDate
  const tone: WhatsappTemplateTone = !due ? 'FRIENDLY' : due < opts.today ? 'URGENT' : due === opts.today ? 'DUE_TODAY' : 'FRIENDLY'
  const overdueDays = due && due < opts.today ? Math.round((Date.parse(opts.today) - Date.parse(due)) / 86_400_000) : 0
  return renderWhatsappTemplate(DEFAULT_WHATSAPP_TEMPLATES[tone], {
    clientName: opts.clientName,
    businessName: opts.businessName,
    amount: opts.balance,
    currency: opts.currency,
    dueDate: due,
    overdueDays,
  })
}

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, CalendarDays, CircleCheckBig, Clock3, CreditCard, Eye, Loader2, Mail, TriangleAlert } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { AlertItem, AlertListResponse, AlertReadResponse } from '@fio/shared'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { Money } from '@/components/clients/Money'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { relativeTime, weekdayName } from '@/lib/dates'
import { onLedgerChanged } from '@/lib/ledger-events'
import { useBack } from '@/lib/navigation'
import { cn } from '@/lib/utils'

type Chip = 'ALL' | 'DUE' | 'UPCOMING'

/** Centro de Alertas de Cobranza (RF-06.1) fiel a notificaciones.jpg. Vista enfocada, sin barra inferior. */
export function AlertsPage() {
  const navigate = useNavigate()
  const back = useBack('/')
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const timezone = business?.timezone ?? 'America/La_Paz'
  const [chip, setChip] = useState<Chip>('ALL')
  const [data, setData] = useState<AlertListResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)

  // Se pide siempre la lista completa y se filtra en cliente: los chips cambian al instante.
  const load = useCallback(() => {
    const ctrl = new AbortController()
    api
      .get<AlertListResponse>('/alerts?filter=ALL', { signal: ctrl.signal })
      .then((r) => {
        setData(r)
        setError(null)
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof ApiError ? e.message : 'No se pudieron cargar las alertas.')
      })
    return () => ctrl.abort()
  }, [])
  useEffect(load, [load])
  useEffect(() => onLedgerChanged(load), [load])

  const items = (data?.items ?? []).filter((a) =>
    chip === 'ALL' ? true : chip === 'DUE' ? a.type !== 'UPCOMING' : a.type === 'UPCOMING',
  )
  const unread = data?.unreadCount ?? 0
  const days = data?.alertDaysBeforeDue ?? 3

  async function markAll() {
    if (!data || unread === 0 || markingAll) return
    setMarkingAll(true)
    try {
      const r = await api.post<AlertReadResponse>('/alerts/read-all')
      const readAt = new Date().toISOString()
      setData({ ...data, unreadCount: r.unreadCount, items: data.items.map((a) => ({ ...a, isRead: true, readAt: a.readAt ?? readAt })) })
      toast.success('Todas las alertas quedaron como leídas')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo marcar como leídas.')
    } finally {
      setMarkingAll(false)
    }
  }

  /** Marca leída (sin bloquear la navegación) y abre el destino de la acción. */
  function act(a: AlertItem, to: string) {
    if (!a.isRead) {
      setData((d) => (d ? { ...d, unreadCount: Math.max(0, d.unreadCount - 1), items: d.items.map((x) => (x.id === a.id ? { ...x, isRead: true } : x)) } : d))
      void api.post(`/alerts/${a.id}/read`).catch(() => undefined)
    }
    navigate(to)
  }

  const chips: { value: Chip; label: string }[] = [
    { value: 'ALL', label: `Todas (${data?.counts.all ?? 0})` },
    { value: 'DUE', label: 'Vencidas' },
    { value: 'UPCOMING', label: `Próximas (${days === 1 ? '1 día' : `1-${days} días`})` },
  ]

  return (
    <div className="mx-auto min-h-dvh w-full max-w-md pb-safe">
      <header className="sticky top-0 z-30 flex items-center gap-1 bg-background/95 px-2 pt-[calc(0.5rem+var(--safe-top))] pb-2 backdrop-blur">
        <button type="button" onClick={back} aria-label="Volver" className="flex size-11 shrink-0 items-center justify-center rounded-full text-slate-800 hover:bg-muted">
          <ArrowLeft className="size-6" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[clamp(1.1rem,5.2vw,1.35rem)] font-bold text-slate-900">Alertas de Cobranza</h1>
        <button
          type="button"
          onClick={markAll}
          disabled={unread === 0 || markingAll}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[0.95rem] font-semibold text-primary disabled:text-slate-400"
        >
          {markingAll ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Marcar leídas
        </button>
      </header>

      <div role="tablist" aria-label="Filtrar alertas" className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pt-1 pb-3">
        {chips.map((c) => {
          const active = c.value === chip
          return (
            <button
              key={c.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setChip(c.value)}
              className={cn(
                'flex h-11 shrink-0 items-center rounded-full px-3 text-[clamp(0.84rem,3.9vw,0.92rem)] font-medium whitespace-nowrap transition active:scale-[0.98]',
                active ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'bg-muted text-slate-700',
              )}
            >
              <span className="money">{c.label}</span>
            </button>
          )
        })}
      </div>

      <main className="space-y-3 px-4 pb-6">
        {error && !data ? (
          <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
            {error}{' '}
            <button type="button" onClick={load} className="min-h-11 font-semibold underline">
              Reintentar
            </button>
          </p>
        ) : data === null ? (
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-10 text-center shadow-sm ring-1 ring-slate-200/70">
            <span className="flex size-14 items-center justify-center rounded-full bg-accent">
              <CircleCheckBig className="size-7 text-primary" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="text-[1.05rem] font-semibold text-slate-900">¡Todo al día!</p>
            <p className="-mt-1 text-[0.95rem] text-slate-600">
              {chip === 'ALL' ? 'No tienes alertas pendientes.' : chip === 'DUE' ? 'No hay cuentas vencidas.' : 'Nada vence en los próximos días.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {items.map((a) => (
              <AlertCard key={a.id} alert={a} currency={currency} timezone={timezone} onAct={act} />
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

const TYPE_UI = {
  DUE_TODAY: { circle: 'bg-red-100 text-red-600', dot: 'bg-red-600' },
  OVERDUE: { circle: 'bg-red-100 text-red-600', dot: 'bg-red-600' },
  UPCOMING: { circle: 'bg-amber-100 text-amber-500', dot: 'bg-amber-500' },
} as const

function AlertCard({
  alert: a,
  currency,
  timezone,
  onAct,
}: {
  alert: AlertItem
  currency: string
  timezone: string
  onAct: (a: AlertItem, to: string) => void
}) {
  const ui = TYPE_UI[a.type]
  const amount = <Money amount={a.amount} currency={currency} />
  let icon: ReactNode
  let title: string
  let body: ReactNode
  let action: ReactNode

  if (a.type === 'DUE_TODAY') {
    icon = <TriangleAlert className="size-7" strokeWidth={1.9} />
    title = '¡Pago vencido hoy!'
    body = (
      <>
        {a.clientName} debe liquidar {amount} hoy
      </>
    )
    action = (
      <ActionButton className="bg-primary text-primary-foreground shadow-sm shadow-primary/30" onClick={() => onAct(a, `/reminders?clientId=${a.clientId}&tone=DUE_TODAY`)}>
        <WhatsAppIcon className="size-5" strokeWidth={2} /> Cobrar / WhatsApp
      </ActionButton>
    )
  } else if (a.type === 'OVERDUE') {
    icon = <CreditCard className="size-7" strokeWidth={1.9} />
    title = `Deuda atrasada (${a.overdueDays} ${a.overdueDays === 1 ? 'día' : 'días'})`
    body = (
      <>
        {a.clientName} tiene un saldo vencido de {amount}
      </>
    )
    action = (
      <ActionButton className="bg-red-100 text-red-700" onClick={() => onAct(a, `/reminders?clientId=${a.clientId}&tone=URGENT`)}>
        <Mail className="size-5" strokeWidth={1.9} /> Recordar
      </ActionButton>
    )
  } else {
    const soon = a.daysUntilDue <= 2
    icon = soon ? <Clock3 className="size-7" strokeWidth={1.9} /> : <CalendarDays className="size-7" strokeWidth={1.9} />
    title = a.daysUntilDue === 1 ? 'Vence mañana' : `Vence en ${a.daysUntilDue} días`
    body = (
      <>
        {a.clientName} tiene un pago de {amount} para el {weekdayName(a.dueDate)}
      </>
    )
    action = (
      <ActionButton className="bg-amber-100 text-amber-700" onClick={() => onAct(a, `/clients/${a.clientId}`)}>
        <Eye className="size-5" strokeWidth={1.9} /> Ver cuenta
      </ActionButton>
    )
  }

  return (
    <li className="flex gap-3 rounded-2xl bg-card p-3.5 shadow-sm ring-1 ring-slate-200/70">
      <span aria-hidden="true" className={cn('flex size-[3.25rem] shrink-0 items-center justify-center rounded-full', ui.circle)}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-[1.05rem] leading-snug font-bold text-slate-900">{title}</h2>
          <span className="mt-0.5 flex shrink-0 items-center gap-2 text-[0.8rem] whitespace-nowrap text-slate-500">
            {relativeTime(a.createdAt, timezone)}
            {a.isRead ? null : <span className={cn('size-2.5 rounded-full', ui.dot)} role="img" aria-label="No leída" />}
          </span>
        </div>
        <p className="mt-1 text-[0.95rem] leading-snug break-words text-slate-600">{body}</p>
        <div className="mt-2.5">{action}</div>
      </div>
    </li>
  )
}

function ActionButton({ className, onClick, children }: { className: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn('inline-flex h-11 items-center gap-2 rounded-full px-4 text-[0.95rem] font-semibold transition active:scale-[0.98]', className)}>
      {children}
    </button>
  )
}

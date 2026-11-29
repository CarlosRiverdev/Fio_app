import { useEffect, useState, type ReactNode } from 'react'
import { Loader2, Search } from 'lucide-react'
import type { ClientSummary } from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { BottomSheet, BottomSheetBody } from '@/components/ledger/BottomSheet'
import { useAuth } from '@/auth/auth-context'
import { api } from '@/lib/api-client'
import { amountColor } from '@/lib/client-display'
import { cn } from '@/lib/utils'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** WITH_DEBT: todos con saldo; ALERTS: sólo vencidos y por vencer. */
  scope: 'WITH_DEBT' | 'ALERTS'
  empty: string
  /** Acción por fila (botón o enlace). Si no se da, la fila es informativa. */
  renderAction?: (c: ClientSummary) => ReactNode
  onPick?: (c: ClientSummary) => void
  footerNote?: ReactNode
}

/**
 * Selector compacto de clientes con deuda (vencidos primero: el backend ya
 * ordena OVERDUE > PENDING > UP_TO_DATE). Base de "Registrar Pago",
 * "Recordatorio" y la campana de alertas.
 */
export function DebtorsSheet(props: Props) {
  return (
    <BottomSheet open={props.open} onOpenChange={props.onOpenChange} title={props.title} description={props.description}>
      <BottomSheetBody>
        <DebtorsList {...props} />
      </BottomSheetBody>
    </BottomSheet>
  )
}

function DebtorsList({ scope, empty, renderAction, onPick, footerNote }: Props) {
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const [q, setQ] = useState('')
  const [items, setItems] = useState<ClientSummary[] | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ filter: 'WITH_DEBT', ...(q.trim() ? { search: q.trim() } : {}) })
      api
        .get<ClientSummary[]>(`/clients?${qs}`, { signal: ctrl.signal })
        .then((r) => setItems(scope === 'ALERTS' ? r.filter((c) => c.status !== 'UP_TO_DATE') : r))
        .catch(() => undefined)
    }, q ? 220 : 0)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [q, scope])

  return (
    <div className="space-y-3">
      <div className="flex h-11 items-center gap-2.5 rounded-xl bg-muted px-3.5 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60">
        <Search className="size-[1.15rem] shrink-0 text-slate-500" aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar cliente…"
          aria-label="Buscar cliente"
          className="h-full min-w-0 flex-1 bg-transparent text-[0.95rem] outline-none placeholder:text-slate-400"
        />
      </div>
      {items === null ? (
        <div className="flex justify-center py-8" aria-busy="true">
          <Loader2 className="size-6 animate-spin text-slate-400" />
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-2xl bg-muted px-4 py-6 text-center text-[0.95rem] text-slate-600">{q ? 'Nadie coincide con la búsqueda.' : empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((c) => {
            const body = (
              <>
                <ClientAvatar name={c.name} seed={c.id} className="size-10 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.95rem] font-semibold text-slate-900">{c.name}</span>
                  <StatusBadge status={c.status} className="mt-0.5 h-5 px-2 text-[0.72rem]" />
                </span>
                <Money amount={c.balance} currency={currency} className={cn('shrink-0 text-[0.95rem] font-bold', amountColor(c.status, c.balance))} />
              </>
            )
            return (
              <li key={c.id} className="flex items-center gap-2">
                {onPick ? (
                  <button type="button" onClick={() => onPick(c)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left hover:bg-muted active:bg-muted">
                    {body}
                  </button>
                ) : (
                  <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-2">{body}</div>
                )}
                {renderAction?.(c)}
              </li>
            )
          })}
        </ul>
      )}
      {footerNote}
    </div>
  )
}

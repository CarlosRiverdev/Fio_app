import { useState } from 'react'
import { CreditCard, Ellipsis, Loader2, Pencil, Phone, Plus, TriangleAlert, UserX, Wallet } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { compareAmounts, formatMoney, type TimelineEntry } from '@fio/shared'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { ClientFormSheet } from '@/components/clients/ClientFormSheet'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { AnotarFioSheet } from '@/components/ledger/AnotarFioSheet'
import { DetailLayout } from '@/components/layout/DetailLayout'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { useClientStatement } from '@/hooks/use-client-statement'
import { api, ApiError } from '@/lib/api-client'
import { METHOD_LABEL } from '@/lib/client-display'
import { formatIsoDate, movementDateTime } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { formatPhone, whatsappUrl } from '@/lib/whatsapp'

/** Detalle de cliente / estado de cuenta (RF-03, RF-04). Vista enfocada, sin barra inferior. */
export function ClientDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const { data, error, reload } = useClientStatement(id)
  const [fioOpen, setFioOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [confirmDeactivate, setConfirmDeactivate] = useState(false)
  const [movement, setMovement] = useState<TimelineEntry | null>(null)

  if (error) {
    return (
      <DetailLayout title="Detalle de Cliente" onBack={() => navigate('/clients')}>
        <p className="mx-5 rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>
      </DetailLayout>
    )
  }
  if (!data) {
    return (
      <DetailLayout title="Detalle de Cliente" onBack={() => navigate('/clients')}>
        <div className="space-y-4 px-5" aria-busy="true">
          <Skeleton className="h-24 rounded-3xl" />
          <Skeleton className="h-52 rounded-3xl" />
          <Skeleton className="h-14 rounded-2xl" />
        </div>
      </DetailLayout>
    )
  }

  const { client } = data
  const credit = client.balance.startsWith('-')
  const wa = whatsappUrl(client.phoneCountryCode, client.phoneNumber)
  const overLimit = data.effectiveCreditLimit !== null && compareAmounts(client.balance, data.effectiveCreditLimit) > 0

  async function deactivate() {
    try {
      await api.delete(`/clients/${client.id}`)
      toast.success(`${client.name} se quitó de la libreta. Su historial se conserva.`)
      navigate('/clients', { replace: true })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo desactivar.')
    }
  }

  return (
    <DetailLayout
      title="Detalle de Cliente"
      onBack={() => navigate('/clients')}
      action={
        client.isActive ? (
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Más opciones" className="flex size-11 items-center justify-center rounded-full text-slate-700 hover:bg-muted">
              <Ellipsis className="size-6" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                <Pencil /> Editar cliente
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDeactivate(true)}>
                <UserX /> Desactivar cliente
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null
      }
    >
      <div className="px-4">
        <section className="flex items-center gap-4">
          <ClientAvatar name={client.name} seed={client.id} className="size-[4.5rem] text-2xl" />
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-2 text-[1.4rem] leading-tight font-bold break-words text-slate-900">{client.name}</h2>
            {client.phoneNumber ? (
              <p className="mt-0.5 flex items-center gap-1.5 text-slate-600">
                <Phone className="size-4" aria-hidden="true" />
                <span className="money">{formatPhone(client.phoneCountryCode, client.phoneNumber)}</span>
              </p>
            ) : null}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {credit ? (
                <span className="inline-flex h-6 items-center rounded-full bg-emerald-50 px-2.5 text-[0.8rem] font-medium text-emerald-700">Saldo a favor</span>
              ) : (
                <StatusBadge status={client.status} />
              )}
              {!client.isActive ? (
                <span className="inline-flex h-6 items-center rounded-full bg-slate-200 px-2.5 text-[0.8rem] font-medium text-slate-700">Desactivado</span>
              ) : null}
            </div>
          </div>
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Escribir a ${client.name} por WhatsApp`}
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-md shadow-primary/30 active:scale-95"
            >
              <WhatsAppIcon className="size-7" strokeWidth={2} />
            </a>
          ) : null}
        </section>

        <section
          aria-label="Saldo"
          className="mt-5 rounded-3xl bg-linear-to-br from-[#047857] via-[#059669] to-[#10B981] p-4 pt-5 text-white shadow-lg shadow-primary/25"
        >
          <div className="flex items-start gap-4 px-1">
            <Wallet className="mt-1 size-9 shrink-0 opacity-90" strokeWidth={1.5} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[1.05rem] opacity-95">{credit ? 'Saldo a favor' : 'Saldo actual'}</p>
              <Money amount={client.balance} currency={currency} absolute showCode className="block text-[2.3rem] leading-tight font-bold" codeClassName="opacity-90" />
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 divide-x divide-slate-200 rounded-2xl bg-card py-3 text-slate-900">
            <div className="min-w-0 px-4">
              <p className="text-sm text-slate-600">Total fiado</p>
              <Money amount={data.totalFios} currency={currency} showCode className="block truncate text-[1.05rem] font-bold" />
            </div>
            <div className="min-w-0 px-4">
              <p className="text-sm text-slate-600">Total abonado</p>
              <Money amount={data.totalPayments} currency={currency} showCode className="block truncate text-[1.05rem] font-bold" />
            </div>
          </div>
        </section>

        {overLimit ? (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            Supera su límite de crédito de <span className="money font-semibold">{formatMoney(data.effectiveCreditLimit!, currency)}</span>
          </p>
        ) : null}

        {client.isActive ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setFioOpen(true)}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-[1.05rem] font-semibold text-primary-foreground shadow-md shadow-primary/25 active:scale-[0.98]"
            >
              <Plus className="size-6" strokeWidth={2.25} aria-hidden="true" /> Anotar Fío
            </button>
            <Link
              to={`/clients/${client.id}/pay`}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-card text-[1.05rem] font-semibold text-slate-900 active:scale-[0.98]"
            >
              <CreditCard className="size-6" strokeWidth={1.75} aria-hidden="true" /> Registrar Pago
            </Link>
          </div>
        ) : null}

        <section aria-label="Historial de movimientos" className="mt-7 pb-6">
          <h3 className="mb-3 text-[1.2rem] font-bold text-slate-900">Historial de Movimientos</h3>
          {data.timeline.length === 0 ? (
            <p className="rounded-2xl bg-card p-5 text-center text-slate-500 ring-1 ring-slate-200/70">Todavía no hay movimientos.</p>
          ) : (
            <Timeline items={data.timeline} currency={currency} timezone={business?.timezone ?? 'America/La_Paz'} onSelect={setMovement} />
          )}
        </section>
      </div>

      <AnotarFioSheet open={fioOpen} onOpenChange={setFioOpen} client={client} onSaved={() => void reload()} />
      <ClientFormSheet open={editOpen} onOpenChange={setEditOpen} client={client} onSaved={() => void reload()} />
      <ConfirmDialog
        open={confirmDeactivate}
        onOpenChange={setConfirmDeactivate}
        title={`¿Desactivar a ${client.name}?`}
        description="Dejará de aparecer en tu libreta. Su historial de fíos y abonos se conserva."
        confirmLabel="Desactivar"
        onConfirm={deactivate}
      />
      <MovementDialog movement={movement} currency={currency} onClose={() => setMovement(null)} onVoided={() => void reload()} />
    </DetailLayout>
  )
}

function Timeline({
  items,
  currency,
  timezone,
  onSelect,
}: {
  items: TimelineEntry[]
  currency: string
  timezone: string
  onSelect: (m: TimelineEntry) => void
}) {
  return (
    <ol className="relative space-y-2.5 before:absolute before:top-2 before:bottom-2 before:left-[0.4rem] before:w-0.5 before:bg-slate-200">
      {items.map((m) => {
        const isFio = m.type === 'FIO'
        const { date, time } = movementDateTime(m.createdAt, timezone)
        const title = m.description || (isFio ? 'Fío' : 'Abono')
        const subtitle = isFio
          ? m.dueDate
            ? `Vence ${formatIsoDate(m.dueDate)}`
            : null
          : m.method
            ? METHOD_LABEL[m.method]
            : null
        return (
          <li key={m.id} className="relative flex items-center gap-2 pl-6">
            <span
              aria-hidden="true"
              className={cn(
                'absolute left-0 size-3.5 rounded-full ring-4 ring-background',
                m.voided ? 'bg-slate-300' : isFio ? 'bg-red-600' : 'bg-emerald-600',
              )}
            />
            <div className="w-[4.85rem] shrink-0 leading-tight whitespace-nowrap">
              <p className="text-[0.78rem] text-slate-800">{date}</p>
              <p className="mt-0.5 text-[0.72rem] text-slate-500">{time}</p>
            </div>
            <button
              type="button"
              onClick={() => onSelect(m)}
              className={cn(
                'flex min-h-16 min-w-0 flex-1 items-center gap-2 rounded-2xl bg-card px-3 py-2.5 text-left shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50',
                m.voided && 'opacity-60',
              )}
            >
              <div className="min-w-0 flex-1">
                <p className={cn('line-clamp-2 text-[0.92rem] leading-snug font-medium break-words text-slate-900', m.voided && 'line-through')}>{title}</p>
                <p className="truncate text-[0.8rem] text-slate-500">{m.voided ? 'Anulado' : subtitle}</p>
              </div>
              <div className="shrink-0 text-right">
                <Money
                  amount={m.amount}
                  currency={currency}
                  forceSign={isFio ? '+' : '-'}
                  className={cn('block text-[0.98rem] font-bold', m.voided ? 'text-slate-400 line-through' : isFio ? 'text-red-600' : 'text-emerald-600')}
                />
                <p className="text-[0.75rem] text-slate-600">
                  Saldo: <Money amount={m.runningBalance} currency={currency} />
                </p>
              </div>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** Detalle de un movimiento con opción de anularlo (corrige errores sin borrar historial). */
function MovementDialog({
  movement,
  currency,
  onClose,
  onVoided,
}: {
  movement: TimelineEntry | null
  currency: string
  onClose: () => void
  onVoided: () => void
}) {
  const [busy, setBusy] = useState(false)
  if (!movement) return null
  const isFio = movement.type === 'FIO'

  async function voidIt() {
    if (!movement || busy) return
    setBusy(true)
    try {
      await api.post(`/${isFio ? 'fios' : 'payments'}/${movement.id}/void`, {})
      toast.success(isFio ? 'Fío anulado' : 'Abono anulado')
      onVoided()
      onClose()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo anular.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl p-5">
        <DialogHeader>
          <DialogTitle className="text-lg">{isFio ? 'Fío' : 'Abono'}</DialogTitle>
          <DialogDescription>{movement.description || (isFio ? 'Sin notas' : 'Sin nota')}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-y-2 text-[0.95rem]">
          <dt className="text-slate-500">Monto</dt>
          <dd className="text-right font-semibold">
            <Money amount={movement.amount} currency={currency} />
          </dd>
          {isFio && movement.pendingAmount !== null ? (
            <>
              <dt className="text-slate-500">Pendiente</dt>
              <dd className="text-right"><Money amount={movement.pendingAmount} currency={currency} /></dd>
            </>
          ) : null}
          {movement.dueDate ? (
            <>
              <dt className="text-slate-500">Vence</dt>
              <dd className="text-right">{formatIsoDate(movement.dueDate)}</dd>
            </>
          ) : null}
          {movement.method ? (
            <>
              <dt className="text-slate-500">Método</dt>
              <dd className="text-right">{METHOD_LABEL[movement.method]}</dd>
            </>
          ) : null}
          <dt className="text-slate-500">Origen</dt>
          <dd className="text-right">{movement.origin === 'AI_VOICE' ? 'Asistente de voz' : 'Manual'}</dd>
        </dl>
        <DialogFooter>
          {movement.voided ? (
            <p className="w-full text-center text-sm text-slate-500">Este movimiento ya fue anulado.</p>
          ) : (
            <button
              type="button"
              onClick={voidIt}
              disabled={busy}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-destructive/10 font-semibold text-destructive disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Anular {isFio ? 'fío' : 'abono'}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


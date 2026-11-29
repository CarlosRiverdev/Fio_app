import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Bell, Check, ChevronRight, CreditCard, Filter, Plus, Search, User, Users, Wallet, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import {
  formatMoneyParts,
  localIsoDate,
  type DashboardResponse,
  type DashboardStatusFilter,
  type RecentAccountItem,
} from '@fio/shared'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { BusinessAvatar } from '@/components/home/BusinessAvatar'
import { DebtorsSheet } from '@/components/home/DebtorsSheet'
import { LastMovementText } from '@/components/home/LastMovementText'
import { AnotarFioSheet } from '@/components/ledger/AnotarFioSheet'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { onLedgerChanged } from '@/lib/ledger-events'
import { amountColor } from '@/lib/client-display'
import { buildReminderText } from '@/lib/reminder'
import { cn } from '@/lib/utils'
import { whatsappUrl } from '@/lib/whatsapp'

const STATUS_OPTIONS: { value: DashboardStatusFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'OVERDUE', label: 'Vencidos' },
  { value: 'PENDING', label: 'Pendientes' },
  { value: 'UP_TO_DATE', label: 'Al corriente' },
]

type SheetKind = 'fio' | 'pay' | 'reminder' | 'alerts' | null

/** Panel principal (RF-02) fiel a home2.jpg; la barra inferior conserva el micrófono (RF-05.1). */
export function HomePage() {
  const { business } = useAuth()
  const navigate = useNavigate()
  const currency = business?.currency ?? 'Bs.'
  const timezone = business?.timezone ?? 'America/La_Paz'
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<DashboardStatusFilter>('ALL')
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  // Fíos/abonos guardados desde cualquier formulario (incluido el asistente de voz).
  useEffect(() => onLedgerChanged(reload), [reload])

  // KPIs + cuentas en una sola petición. Se conserva el dato anterior mientras
  // recarga (búsqueda/filtro/nuevo fío): sin parpadeos ni saltos de layout.
  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ status, limit: '10', ...(search.trim() ? { search: search.trim() } : {}) })
      api
        .get<DashboardResponse>(`/dashboard?${qs}`, { signal: ctrl.signal })
        .then((r) => {
          setData(r)
          setError(null)
        })
        .catch((e) => {
          if (e instanceof DOMException && e.name === 'AbortError') return
          setError(e instanceof ApiError ? e.message : 'No se pudo cargar el resumen.')
        })
    }, search ? 250 : 0)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [search, status, tick])

  const kpis = data?.kpis
  const filtered = status !== 'ALL' || search.trim() !== ''
  const isNewBusiness = data !== null && !filtered && data.recentAccounts.length === 0
  const close = (o: boolean) => !o && setSheet(null)

  return (
    <div className="px-4 pt-[calc(0.75rem+var(--safe-top))] pb-4">
      <header className="flex items-center gap-3">
        <BusinessAvatar name={business?.name ?? 'Mi negocio'} logoUrl={business?.logoUrl ?? null} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[1.15rem] leading-tight font-bold text-slate-900">{business?.name ?? 'Mi negocio'}</h1>
          <p className="text-[0.88rem] text-slate-500">Gestión de Fiados</p>
        </div>
        <button
          type="button"
          onClick={() => setSheet('alerts')}
          aria-label={kpis?.alertsCount ? `Alertas: ${kpis.alertsCount}` : 'Alertas'}
          className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-muted"
        >
          <Bell className="size-6" strokeWidth={1.75} />
          {kpis && kpis.alertsCount > 0 ? (
            <span className="money absolute top-0.5 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[0.7rem] font-bold text-white ring-2 ring-background">
              {kpis.alertsCount > 99 ? '99+' : kpis.alertsCount}
            </span>
          ) : null}
        </button>
      </header>

      {error && !data ? (
        <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          {error}{' '}
          <button type="button" onClick={reload} className="min-h-11 font-semibold underline">
            Reintentar
          </button>
        </p>
      ) : null}

      <section
        aria-label="Resumen"
        className="relative mt-4 overflow-hidden rounded-3xl bg-linear-to-br from-[#047857] via-[#059669] to-[#10B981] p-3.5 pt-4 text-white shadow-lg shadow-primary/25"
      >
        {/* Barras decorativas (como en el mockup). */}
        <div aria-hidden="true" className="pointer-events-none absolute top-5 right-5 flex items-end gap-1.5 opacity-[0.18]">
          <span className="h-8 w-3 rounded-full bg-white" />
          <span className="h-12 w-3 rounded-full bg-white" />
          <span className="h-16 w-3 rounded-full bg-white" />
        </div>
        <div className="flex items-start gap-3 px-1">
          <Wallet className="mt-0.5 size-8 shrink-0 opacity-90" strokeWidth={1.5} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[0.98rem] opacity-95">Total por Cobrar</p>
            {kpis ? (
              <p className="leading-tight">
                <Money amount={kpis.totalReceivable} currency={currency} className="text-[clamp(1.6rem,8.4vw,2.05rem)] font-bold" />{' '}
                <CurrencyCode currency={currency} className="text-[1.05rem] opacity-90" />
              </p>
            ) : (
              <Skeleton className="mt-1 h-9 w-48 bg-white/25" />
            )}
          </div>
        </div>
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <Link
            to="/clients?filter=OVERDUE"
            className="flex min-h-[4.25rem] min-w-0 items-start gap-2 rounded-2xl bg-card px-3 py-2.5 text-slate-900 active:scale-[0.98]"
          >
            <span className="mt-1.5 size-3 shrink-0 rounded-full bg-red-600 ring-3 ring-red-100" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-[0.85rem] text-slate-600">Vencido:</span>
              {kpis ? (
                <span className="block leading-tight">
                  <Money amount={kpis.overdueAmount} currency={currency} className="text-[clamp(0.92rem,4.1vw,1rem)] font-bold" />{' '}
                  <CurrencyCode currency={currency} className="text-[0.7rem] font-semibold text-slate-600" />
                </span>
              ) : (
                <Skeleton className="mt-1 h-5 w-20" />
              )}
            </span>
          </Link>
          <Link
            to="/clients?filter=WITH_DEBT"
            className="flex min-h-[4.25rem] min-w-0 items-start gap-2 rounded-2xl bg-card px-3 py-2.5 text-slate-900 active:scale-[0.98]"
          >
            <User className="mt-0.5 size-5 shrink-0 text-slate-700" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0">
              {kpis ? (
                <span className="money block text-[1.05rem] leading-tight font-bold">{kpis.clientsWithDebtCount}</span>
              ) : (
                <Skeleton className="h-5 w-8" />
              )}
              <span className="block text-[0.85rem] leading-tight text-slate-600">
                {kpis?.clientsWithDebtCount === 1 ? 'cliente con saldo' : 'clientes con saldo'}
              </span>
            </span>
          </Link>
        </div>
      </section>

      <nav aria-label="Accesos rápidos" className="mt-4 grid grid-cols-4 gap-1">
        <QuickAction label="Anotar Fío" color="bg-[#059669] shadow-emerald-600/30" onClick={() => setSheet('fio')}>
          <Plus className="size-7" strokeWidth={2.25} />
        </QuickAction>
        <QuickAction label="Registrar Pago" color="bg-[#3B82F6] shadow-blue-500/30" onClick={() => setSheet('pay')}>
          <CreditCard className="size-6" strokeWidth={2} />
        </QuickAction>
        <QuickAction label="Recordatorio" color="bg-[#F59E0B] shadow-amber-500/30" onClick={() => setSheet('reminder')}>
          <WhatsAppIcon className="size-7" strokeWidth={2} />
        </QuickAction>
        <QuickAction label="Clientes" color="bg-[#8B5CF6] shadow-violet-500/30" onClick={() => navigate('/clients')}>
          <Users className="size-6" strokeWidth={2} />
        </QuickAction>
      </nav>

      <div className="mt-4 flex gap-2">
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-muted px-3.5 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60">
          <Search className="size-[1.15rem] shrink-0 text-slate-500" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente o teléfono…"
            aria-label="Buscar cuentas"
            className="h-full min-w-0 flex-1 bg-transparent text-[0.95rem] outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
          />
          {search ? (
            <button type="button" onClick={() => setSearch('')} aria-label="Limpiar búsqueda" className="-mr-2 flex size-11 items-center justify-center text-slate-500">
              <X className="size-5" />
            </button>
          ) : null}
        </div>
        <StatusFilterButton value={status} onChange={setStatus} />
      </div>

      <section aria-label="Cuentas recientes" className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[1.15rem] font-bold text-slate-900">Cuentas Recientes</h2>
          <Link to="/clients" className="-mr-1 flex min-h-11 items-center gap-0.5 px-1 text-[0.92rem] font-semibold text-primary">
            Ver todas <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {data === null ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-16 rounded-2xl" />
            ))}
          </div>
        ) : isNewBusiness ? (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-8 text-center shadow-sm ring-1 ring-slate-200/70">
            <span className="flex size-12 items-center justify-center rounded-full bg-accent">
              <Wallet className="size-6 text-primary" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="font-semibold text-slate-900">¡Bienvenido a tu libreta!</p>
            <p className="-mt-1 text-[0.92rem] text-slate-600">Anota tu primer fío y aquí verás a quién le fiaste y cuánto te deben.</p>
            <button
              type="button"
              onClick={() => setSheet('fio')}
              className="flex h-12 items-center gap-2 rounded-2xl bg-primary px-5 font-semibold text-primary-foreground shadow-sm shadow-primary/30"
            >
              <Plus className="size-5" aria-hidden="true" /> Anotar mi primer fío
            </button>
          </div>
        ) : data.recentAccounts.length === 0 ? (
          <p className="rounded-2xl bg-card px-4 py-6 text-center text-[0.95rem] text-slate-600 ring-1 ring-slate-200/70">
            No hay cuentas que coincidan.
          </p>
        ) : (
          <ul className="space-y-2">
            {data.recentAccounts.map((a) => (
              <RecentAccountCard key={a.clientId} account={a} currency={currency} timezone={timezone} />
            ))}
          </ul>
        )}
      </section>

      <AnotarFioSheet open={sheet === 'fio'} onOpenChange={close} />
      <DebtorsSheet
        open={sheet === 'pay'}
        onOpenChange={close}
        title="Registrar Pago"
        description="Elige a quién le vas a cobrar"
        scope="WITH_DEBT"
        empty="Nadie te debe por ahora. 🎉"
        onPick={(c) => navigate(`/clients/${c.id}/pay`)}
      />
      <DebtorsSheet
        open={sheet === 'reminder'}
        onOpenChange={close}
        title="Recordatorios"
        description="Vencidos primero · un toque abre WhatsApp"
        scope="ALERTS"
        empty="No hay clientes vencidos ni por vencer."
        renderAction={(c) => {
          const url = whatsappUrl(
            c.phoneCountryCode,
            c.phoneNumber,
            buildReminderText({
              clientName: c.name,
              balance: c.balance,
              currency,
              businessName: business?.name ?? 'nuestro negocio',
              oldestDueDate: c.oldestDueDate,
              today: localIsoDate(new Date(), timezone),
            }),
          )
          return url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Enviar recordatorio a ${c.name}`}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#F59E0B] text-white shadow-sm active:scale-95"
            >
              <WhatsAppIcon className="size-5" strokeWidth={2} />
            </a>
          ) : (
            <span className="w-14 shrink-0 text-center text-[0.72rem] leading-tight text-slate-400">Sin teléfono</span>
          )
        }}
      />
      <DebtorsSheet
        open={sheet === 'alerts'}
        onOpenChange={close}
        title="Alertas"
        description="Clientes vencidos y por vencer"
        scope="ALERTS"
        empty="Todo al día: no hay alertas. ✅"
        onPick={(c) => navigate(`/clients/${c.id}`)}
        footerNote={<p className="pt-1 text-center text-xs text-slate-400">Centro completo de alertas en Etapa 5</p>}
      />
    </div>
  )
}

/** Código de moneda ("MXN") separado del monto: puede bajar de línea sin cortar la cifra. */
function CurrencyCode({ currency, className }: { currency: string; className?: string }) {
  const code = formatMoneyParts('0', currency).code
  return code ? <span className={cn('inline-block font-medium', className)}>{code}</span> : null
}

function QuickAction({ label, color, onClick, children }: { label: string; color: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl py-1 focus-visible:outline-none">
      <span
        aria-hidden="true"
        className={cn(
          'flex size-[3.6rem] items-center justify-center rounded-full text-white shadow-md transition group-active:scale-95 group-focus-visible:ring-3 group-focus-visible:ring-ring/50',
          color,
        )}
      >
        {children}
      </span>
      <span className="max-w-full text-center text-[clamp(0.72rem,3.2vw,0.8rem)] leading-tight font-medium text-slate-700">{label}</span>
    </button>
  )
}

function StatusFilterButton({ value, onChange }: { value: DashboardStatusFilter; onChange: (v: DashboardStatusFilter) => void }) {
  const [open, setOpen] = useState(false)
  const active = value !== 'ALL'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Filtrar por estado${active ? ` (${STATUS_OPTIONS.find((o) => o.value === value)?.label})` : ''}`}
        className={cn(
          'relative flex size-11 shrink-0 items-center justify-center rounded-xl transition',
          active ? 'bg-accent text-primary ring-2 ring-primary/40' : 'bg-muted text-slate-700',
        )}
      >
        <Filter className="size-5" strokeWidth={1.75} />
        {active ? <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-primary ring-2 ring-white" /> : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 gap-0 p-1">
        <p className="px-3 pt-1.5 pb-1 text-xs font-semibold text-slate-500 uppercase">Estado</p>
        <div role="radiogroup" aria-label="Estado de la cuenta">
          {STATUS_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={o.value === value}
              onClick={() => {
                onChange(o.value)
                setOpen(false)
              }}
              className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-[0.95rem] hover:bg-muted"
            >
              {o.label}
              {o.value === value ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RecentAccountCard({ account: a, currency, timezone }: { account: RecentAccountItem; currency: string; timezone: string }) {
  const credit = a.balance.startsWith('-')
  return (
    <li>
      <Link
        to={`/clients/${a.clientId}`}
        className="flex min-h-16 items-center gap-3 rounded-2xl bg-card px-3 py-2.5 shadow-sm ring-1 ring-slate-200/70 transition active:scale-[0.99] active:bg-slate-50"
      >
        <ClientAvatar name={a.name} seed={a.clientId} className="size-11 text-[0.95rem]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.97rem] font-semibold text-slate-900">{a.name}</p>
          <p className="truncate text-[0.8rem] text-slate-500">
            <LastMovementText movement={a.lastMovement} currency={currency} timezone={timezone} />
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <Money amount={a.balance} currency={currency} absolute className={cn('text-[0.98rem] font-bold', amountColor(a.status, a.balance))} />
          {credit ? (
            <span className="inline-flex h-[1.35rem] items-center rounded-full bg-emerald-50 px-2 text-[0.75rem] font-medium text-emerald-700">Saldo a favor</span>
          ) : (
            <StatusBadge status={a.status} className="h-[1.35rem] px-2 text-[0.75rem]" />
          )}
        </div>
      </Link>
    </li>
  )
}

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Banknote, BarChart3, CalendarDays, Check, ChevronDown, ChevronRight, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatMonthLabel, formatMoney, localIsoDate, type ReportPeriod, type ReportsOverview, type TopDebtor } from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { BarsChart } from '@/components/reports/BarsChart'
import { FIOS_COLOR, PAYMENTS_COLOR } from '@/components/reports/chart-utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { onLedgerChanged } from '@/lib/ledger-events'
import { cn } from '@/lib/utils'

const PERIODS: { value: ReportPeriod; label: string }[] = [
  { value: 'week', label: 'Esta semana' },
  { value: 'month', label: 'Este mes' },
  { value: 'all', label: 'Histórico' },
]

/** Últimos 12 meses (YYYY-MM), el actual primero. */
function lastMonths(current: string, count = 12): string[] {
  const out = [current]
  while (out.length < count) {
    const [y, m] = out[out.length - 1]!.split('-').map(Number) as [number, number]
    out.push(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`)
  }
  return out
}

/** Reportes (RF-07.1) fiel a reportes.jpg. Mantiene la barra inferior con el micrófono. */
export function ReportsPage() {
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const [currentMonth] = useState(() => localIsoDate(new Date(), business?.timezone ?? 'America/La_Paz').slice(0, 7))
  const [period, setPeriod] = useState<ReportPeriod>('month')
  const [month, setMonth] = useState(currentMonth)
  const [data, setData] = useState<ReportsOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => onLedgerChanged(reload), [reload])

  useEffect(() => {
    const ctrl = new AbortController()
    const qs = new URLSearchParams({ period, ...(period === 'month' ? { month } : {}) })
    api
      .get<ReportsOverview>(`/reports/overview?${qs}`, { signal: ctrl.signal })
      .then((r) => {
        setData(r)
        setError(null)
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof ApiError ? e.message : 'No se pudieron cargar los reportes.')
      })
    return () => ctrl.abort()
  }, [period, month, tick])

  // Mientras llega el periodo nuevo se muestra el anterior atenuado (sin saltos de layout).
  const stale = data !== null && (data.period !== period || (period === 'month' && data.month !== month))
  const empty = data !== null && data.series.every((p) => p.fios === '0.00' && p.payments === '0.00')
  const months = useMemo(() => lastMonths(currentMonth), [currentMonth])

  return (
    <div className="px-4 pt-[calc(1rem+var(--safe-top))] pb-4">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-slate-900">Reportes</h1>
          <p className="mt-0.5 text-[0.92rem] text-slate-500">Visualiza el rendimiento de tus fíos</p>
        </div>
        {period === 'month' ? <MonthPicker value={month} months={months} onChange={setMonth} /> : null}
      </header>

      <div role="radiogroup" aria-label="Periodo" className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-muted p-1">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={period === p.value}
            onClick={() => setPeriod(p.value)}
            className={cn(
              'h-11 min-w-0 rounded-full px-1 text-[clamp(0.85rem,3.9vw,0.95rem)] font-medium whitespace-nowrap transition',
              period === p.value ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'text-slate-600',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && !data ? (
        <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          {error}{' '}
          <button type="button" onClick={reload} className="min-h-11 font-semibold underline">
            Reintentar
          </button>
        </p>
      ) : null}

      <div className={cn('transition-opacity', stale && 'opacity-60')} aria-busy={stale || data === null}>
        <section aria-label="Indicadores" className="mt-4 grid grid-cols-2 gap-3">
          <KpiCard
            icon={<Wallet className="size-5" strokeWidth={1.9} />}
            iconClass="bg-[#047857] text-white"
            label="Fíos otorgados"
            amount={data?.kpis.fiosGranted}
            delta={data?.kpis.fiosDeltaPct ?? null}
            comparison={data?.kpis.comparisonLabel ?? ''}
            showDelta={data?.period !== 'all'}
            currency={currency}
          />
          <KpiCard
            icon={<Banknote className="size-5" strokeWidth={1.9} />}
            iconClass="bg-emerald-100 text-emerald-700"
            label="Cobros recibidos"
            amount={data?.kpis.paymentsReceived}
            delta={data?.kpis.paymentsDeltaPct ?? null}
            comparison={data?.kpis.comparisonLabel ?? ''}
            showDelta={data?.period !== 'all'}
            currency={currency}
          />
        </section>

        <section aria-labelledby="chart-title" className="mt-4 rounded-3xl bg-card px-2 py-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2">
            <h2 id="chart-title" className="text-[1.1rem] font-bold text-slate-900">
              Fíos vs. Cobros
            </h2>
            <div className="flex items-center gap-3 text-[0.85rem] text-slate-600" aria-hidden="true">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: FIOS_COLOR }} /> Fíos
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: PAYMENTS_COLOR }} /> Cobros
              </span>
            </div>
          </div>
          {data === null ? (
            <Skeleton className="mt-3 h-52 rounded-2xl" />
          ) : empty ? (
            <div className="mt-3 flex h-52 flex-col items-center justify-center gap-2 rounded-2xl bg-muted/60 px-6 text-center">
              <BarChart3 className="size-8 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              <p className="font-semibold text-slate-700">Sin movimientos en este periodo</p>
              <p className="text-[0.88rem] text-slate-500">Cuando anotes fíos o registres cobros, aquí verás su evolución.</p>
            </div>
          ) : (
            <BarsChart key={`${data.period}-${data.month}`} series={data.series} currency={currency} />
          )}
        </section>

        <section aria-labelledby="top-title" className="mt-4 rounded-3xl bg-card px-4 pt-4 pb-2 shadow-sm ring-1 ring-slate-200/70">
          <div className="flex items-center justify-between">
            <h2 id="top-title" className="text-[1.1rem] font-bold text-slate-900">
              Top deudores
            </h2>
            <Link to="/clients?filter=WITH_DEBT" className="-mr-1 flex min-h-11 items-center gap-0.5 px-1 text-[0.92rem] font-semibold text-primary">
              Ver todos <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {data === null ? (
            <div className="space-y-2 pb-2">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-14 rounded-xl" />
              ))}
            </div>
          ) : data.topDebtors.length === 0 ? (
            <p className="pb-4 text-center text-[0.95rem] text-slate-600">Nadie te debe por ahora. 🎉</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.topDebtors.map((d) => (
                <DebtorRow key={d.clientId} debtor={d} currency={currency} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function MonthPicker({ value, months, onChange }: { value: string; months: string[]; onChange: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Mes: ${formatMonthLabel(value)}. Cambiar mes`}
        className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 text-[0.92rem] font-semibold text-primary"
      >
        <CalendarDays className="size-[1.1rem]" aria-hidden="true" />
        <span className="money">{formatMonthLabel(value)}</span>
        <ChevronDown className="size-4" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-80 w-48 gap-0 overflow-y-auto p-1">
        <div role="radiogroup" aria-label="Mes del reporte">
          {months.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={m === value}
              onClick={() => {
                onChange(m)
                setOpen(false)
              }}
              className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-[0.95rem] hover:bg-muted"
            >
              <span className="money">{formatMonthLabel(m)}</span>
              {m === value ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function KpiCard({
  icon,
  iconClass,
  label,
  amount,
  delta,
  comparison,
  showDelta,
  currency,
}: {
  icon: ReactNode
  iconClass: string
  label: string
  amount: string | undefined
  delta: number | null
  comparison: string
  showDelta: boolean
  currency: string
}) {
  return (
    <div className="min-w-0 rounded-3xl bg-card p-3.5 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', iconClass)}>
          {icon}
        </span>
        <p className="min-w-0 text-[0.85rem] leading-tight text-slate-600">{label}</p>
      </div>
      {amount === undefined ? (
        <Skeleton className="mt-2.5 h-7 w-28" />
      ) : (
        <Money amount={amount} currency={currency} className="mt-2 block truncate text-[clamp(1.05rem,5.2vw,1.35rem)] leading-tight font-bold text-slate-900" />
      )}
      {showDelta ? (
        <div className="mt-1.5 min-h-[2.4rem]">
          {amount === undefined ? null : delta === null ? (
            <p className="text-[0.8rem] leading-tight text-slate-500">Sin comparación previa</p>
          ) : (
            <>
              <p className={cn('flex items-center gap-1 text-[0.9rem] font-semibold', delta >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                {delta >= 0 ? <ArrowUp className="size-4" aria-hidden="true" /> : <ArrowDown className="size-4" aria-hidden="true" />}
                <span className="money">{Math.abs(delta)}%</span>
                <span className="sr-only">{delta >= 0 ? 'más' : 'menos'}</span>
              </p>
              <p className="text-[0.78rem] leading-tight text-slate-500">{comparison}</p>
            </>
          )}
        </div>
      ) : (
        <p className="mt-1.5 text-[0.78rem] leading-tight text-slate-500">Acumulado total</p>
      )}
    </div>
  )
}

function DebtorRow({ debtor: d, currency }: { debtor: TopDebtor; currency: string }) {
  const when =
    d.overdueDays !== null
      ? `${d.overdueDays} ${d.overdueDays === 1 ? 'día' : 'días'} de retraso`
      : d.daysUntilDue === 0
        ? 'Vence hoy'
        : d.daysUntilDue !== null
          ? `Vence en ${d.daysUntilDue} ${d.daysUntilDue === 1 ? 'día' : 'días'}`
          : 'Sin vencimiento'
  return (
    <li>
      <Link
        to={`/clients/${d.clientId}`}
        aria-label={`${d.name}: debe ${formatMoney(d.balance, currency)}, ${when}`}
        className="-mx-2 flex min-h-16 items-center gap-3 rounded-xl px-2 py-2.5 active:bg-slate-50"
      >
        <ClientAvatar name={d.name} seed={d.clientId} className="size-11 text-[0.95rem]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.98rem] font-semibold text-slate-900">{d.name}</p>
          <p className="line-clamp-2 text-[0.82rem] leading-snug text-slate-500">
            Debe <Money amount={d.balance} currency={currency} /> · {when}
          </p>
        </div>
        <StatusBadge status={d.status} className="shrink-0" />
      </Link>
    </li>
  )
}

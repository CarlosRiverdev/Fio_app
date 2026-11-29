import { useCallback, useEffect, useState } from 'react'
import { Plus, Search, UserPlus, Users, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CLIENT_FILTERS, type ClientFilter, type ClientSummary } from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { ClientFormSheet } from '@/components/clients/ClientFormSheet'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { amountColor } from '@/lib/client-display'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { onLedgerChanged } from '@/lib/ledger-events'
import { relativeDay } from '@/lib/dates'
import { cn } from '@/lib/utils'

const FILTERS: { value: ClientFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'WITH_DEBT', label: 'Con deuda' },
  { value: 'OVERDUE', label: 'Vencidos' },
  { value: 'UP_TO_DATE', label: 'Al día' },
]

/**
 * Libreta de Clientes (RF-03). "+ Nuevo" junto al título: sin FAB (no compite con el
 * botón central de voz) y sin botón de filtro (los chips ya filtran).
 */
export function ClientsPage() {
  const { business } = useAuth()
  const navigate = useNavigate()
  const currency = business?.currency ?? 'Bs.'
  const timezone = business?.timezone ?? 'America/La_Paz'
  const [search, setSearch] = useState('')
  // El filtro vive en la URL (?filter=OVERDUE): el Home enlaza directo a "Vencidos" / "Con deuda".
  const [params, setParams] = useSearchParams()
  const rawFilter = params.get('filter')
  const filter: ClientFilter = (CLIENT_FILTERS as readonly string[]).includes(rawFilter ?? '') ? (rawFilter as ClientFilter) : 'ALL'
  const setFilter = (f: ClientFilter) => setParams(f === 'ALL' ? {} : { filter: f }, { replace: true })
  const [clients, setClients] = useState<ClientSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  /** Precarga del modal "Nuevo cliente" desde una búsqueda sin resultados. */
  const [prefill, setPrefill] = useState<{ name?: string; phoneNumber?: string } | undefined>()
  const [reloadTick, setReloadTick] = useState(0)
  const reload = useCallback(() => setReloadTick((t) => t + 1), [])
  // Fíos/abonos guardados desde cualquier formulario (incluido el asistente de voz).
  useEffect(() => onLedgerChanged(reload), [reload])

  // Búsqueda instantánea (debounce 250 ms) + cancelación de peticiones viejas.
  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ filter, ...(search.trim() ? { search: search.trim() } : {}) })
      api
        .get<ClientSummary[]>(`/clients?${qs}`, { signal: ctrl.signal })
        .then((r) => {
          setClients(r)
          setError(null)
        })
        .catch((e) => {
          if (e instanceof DOMException && e.name === 'AbortError') return
          setError(e instanceof ApiError ? e.message : 'No se pudo cargar la libreta.')
        })
    }, search ? 250 : 0)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [search, filter, reloadTick])

  const isFiltered = filter !== 'ALL' || search.trim() !== ''
  const openNew = (initial?: { name?: string; phoneNumber?: string }) => {
    setPrefill(initial)
    setNewOpen(true)
  }

  return (
    <>
      <header className="px-4 pt-[calc(0.875rem+var(--safe-top))] pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate text-[clamp(1.35rem,6.1vw,1.65rem)] leading-tight font-bold tracking-tight text-slate-900">
            Libreta de Clientes
          </h1>
          <button
            type="button"
            onClick={() => openNew()}
            className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-primary pr-3.5 pl-2.5 text-[0.9rem] font-semibold text-primary-foreground shadow-sm shadow-primary/30 transition active:scale-95"
          >
            <Plus className="size-[1.1rem]" strokeWidth={2.5} aria-hidden="true" /> Nuevo
          </button>
        </div>
        <p className="text-[0.9rem] text-slate-500">Gestiona y da seguimiento a tus clientes</p>

        <div className="mt-3 flex h-11 items-center gap-2.5 rounded-xl bg-muted px-3.5 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60">
          <Search className="size-[1.15rem] shrink-0 text-slate-500" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o teléfono…"
            aria-label="Buscar clientes"
            className="h-full min-w-0 flex-1 bg-transparent text-[0.95rem] outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
          />
          {search ? (
            <button type="button" onClick={() => setSearch('')} aria-label="Limpiar búsqueda" className="-mr-2 flex size-11 items-center justify-center text-slate-500">
              <X className="size-5" />
            </button>
          ) : null}
        </div>

        {/* 4 columnas con tipografía fluida: caben completos de 360 a 430 px. */}
        <div role="radiogroup" aria-label="Filtrar clientes" className="mt-2.5 grid grid-cols-[repeat(4,auto)] justify-between gap-1.5">
          {FILTERS.map((f) => {
            const active = f.value === filter
            return (
              <button
                key={f.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setFilter(f.value)}
                className={cn(
                  'h-11 rounded-full px-[clamp(0.6rem,3vw,1.1rem)] text-[clamp(0.82rem,3.6vw,0.9rem)] font-medium whitespace-nowrap transition',
                  active ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'bg-muted text-slate-800',
                )}
              >
                {f.label}
              </button>
            )
          })}
        </div>
      </header>

      <section aria-label="Clientes" className="px-4 pb-4">
        {error ? (
          <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
            {error}{' '}
            <button type="button" onClick={reload} className="min-h-11 font-semibold underline">
              Reintentar
            </button>
          </div>
        ) : clients === null ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-16 rounded-2xl" />
            ))}
          </div>
        ) : clients.length === 0 ? (
          <EmptyState filtered={isFiltered} search={search.trim()} onNew={openNew} />
        ) : (
          <ul className="space-y-2">
            {clients.map((c) => (
              <li key={c.id}>
                <Link
                  to={`/clients/${c.id}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl bg-card px-3 py-2.5 shadow-sm ring-1 ring-slate-200/70 transition active:scale-[0.99] active:bg-slate-50"
                >
                  <ClientAvatar name={c.name} seed={c.id} className="size-11 text-[0.95rem]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.97rem] font-semibold text-slate-900">{c.name}</p>
                    <p className="truncate text-[0.8rem] text-slate-500">Última actividad: {relativeDay(c.lastActivityAt, timezone)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <Money
                      amount={c.balance}
                      currency={currency}
                      absolute
                      className={cn('text-[0.98rem] font-bold', amountColor(c.status, c.balance))}
                    />
                    {c.balance.startsWith('-') ? (
                      <span className="inline-flex h-[1.35rem] items-center rounded-full bg-emerald-50 px-2 text-[0.75rem] font-medium text-emerald-700">
                        Saldo a favor
                      </span>
                    ) : (
                      <StatusBadge status={c.status} className="h-[1.35rem] px-2 text-[0.75rem]" />
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ClientFormSheet
        open={newOpen}
        onOpenChange={setNewOpen}
        initial={prefill}
        onSaved={(c) => navigate(`/clients/${c.id}`)}
      />
    </>
  )
}

function EmptyState({
  filtered,
  search,
  onNew,
}: {
  filtered: boolean
  search: string
  onNew: (initial?: { name?: string; phoneNumber?: string }) => void
}) {
  // Búsqueda sólo con dígitos = probablemente un teléfono: se precarga como teléfono.
  const digits = search.replace(/[\s\-+()]/g, '')
  const asPhone = /^\d{6,15}$/.test(digits)
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-9 text-center shadow-sm ring-1 ring-slate-200/70">
      <span className="flex size-12 items-center justify-center rounded-full bg-accent">
        <Users className="size-6 text-primary" strokeWidth={1.75} aria-hidden="true" />
      </span>
      {search ? (
        <>
          <p className="text-[0.95rem] text-slate-600">Nadie coincide con «{search}».</p>
          <button
            type="button"
            onClick={() => onNew(asPhone ? { phoneNumber: search } : { name: search })}
            className="flex h-12 max-w-full items-center gap-2 rounded-2xl bg-primary px-5 font-semibold text-primary-foreground"
          >
            <UserPlus className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">Crear cliente «{search}»</span>
          </button>
        </>
      ) : filtered ? (
        <p className="text-[0.95rem] text-slate-600">No hay clientes en este filtro.</p>
      ) : (
        <>
          <p className="text-[0.95rem] text-slate-600">Aún no tienes clientes en tu libreta.</p>
          <button type="button" onClick={() => onNew()} className="flex h-12 items-center gap-2 rounded-2xl bg-primary px-5 font-semibold text-primary-foreground">
            <UserPlus className="size-5" aria-hidden="true" /> Agregar el primero
          </button>
        </>
      )}
    </div>
  )
}

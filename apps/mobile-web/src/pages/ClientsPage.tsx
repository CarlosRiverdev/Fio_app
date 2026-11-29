import { useCallback, useEffect, useState } from 'react'
import { FilePlus2, Plus, Search, UserPlus, Users, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import type { ClientFilter, ClientSummary } from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { ClientFormSheet } from '@/components/clients/ClientFormSheet'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { amountColor } from '@/lib/client-display'
import { AnotarFioSheet } from '@/components/ledger/AnotarFioSheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { relativeDay } from '@/lib/dates'
import { cn } from '@/lib/utils'

const FILTERS: { value: ClientFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'WITH_DEBT', label: 'Con deuda' },
  { value: 'OVERDUE', label: 'Vencidos' },
  { value: 'UP_TO_DATE', label: 'Al día' },
]

/** Libreta de Clientes (RF-03). "+ Nuevo" arriba: sin FAB que tape la última tarjeta. */
export function ClientsPage() {
  const { business } = useAuth()
  const navigate = useNavigate()
  const currency = business?.currency ?? 'Bs.'
  const timezone = business?.timezone ?? 'America/La_Paz'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ClientFilter>('ALL')
  const [clients, setClients] = useState<ClientSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [fioOpen, setFioOpen] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const reload = useCallback(() => setReloadTick((t) => t + 1), [])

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

  return (
    <>
      <header className="px-5 pt-[calc(1rem+var(--safe-top))] pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[1.6rem] leading-tight font-bold tracking-tight text-slate-900 min-[400px]:text-[1.75rem]">Libreta de Clientes</h1>
            <p className="mt-0.5 text-[0.95rem] text-slate-500">Gestiona y da seguimiento a tus clientes</p>
          </div>
          <button
            type="button"
            onClick={() => setFioOpen(true)}
            aria-label="Anotar fío"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary transition active:scale-95"
          >
            <FilePlus2 className="size-5" />
          </button>
        </div>

        {/* "+ Nuevo" junto al buscador (corrección UX: sin FAB que tape la última tarjeta). */}
        <div className="mt-4 flex gap-2">
          <div className="flex h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl bg-muted px-4 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60">
            <Search className="size-5 shrink-0 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nombre o teléfono…"
              aria-label="Buscar clientes"
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
            />
            {search ? (
              <button type="button" onClick={() => setSearch('')} aria-label="Limpiar búsqueda" className="-mr-2 flex size-11 items-center justify-center text-slate-500">
                <X className="size-5" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="flex h-12 shrink-0 items-center gap-1 rounded-2xl bg-primary pr-4 pl-3 text-[0.95rem] font-semibold text-primary-foreground shadow-sm shadow-primary/30 transition active:scale-95"
          >
            <Plus className="size-5" strokeWidth={2.5} aria-hidden="true" /> Nuevo
          </button>
        </div>

        {/* 4 columnas con tipografía fluida: caben completos de 360 a 430 px. */}
        <div role="radiogroup" aria-label="Filtrar clientes" className="mt-3 grid grid-cols-[repeat(4,auto)] justify-between gap-1.5">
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
                  'h-11 rounded-full px-[clamp(0.6rem,3vw,1.1rem)] text-[clamp(0.82rem,3.7vw,0.95rem)] font-medium whitespace-nowrap transition',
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
          <div className="space-y-2.5" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-[4.75rem] rounded-2xl" />
            ))}
          </div>
        ) : clients.length === 0 ? (
          <EmptyState filtered={isFiltered} onNew={() => setNewOpen(true)} />
        ) : (
          <ul className="space-y-2.5">
            {clients.map((c) => (
              <li key={c.id}>
                <Link
                  to={`/clients/${c.id}`}
                  className="flex min-h-[4.75rem] items-center gap-3 rounded-2xl bg-card px-3.5 py-3 shadow-sm ring-1 ring-slate-200/70 transition active:scale-[0.99] active:bg-slate-50"
                >
                  <ClientAvatar name={c.name} seed={c.id} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[1.02rem] font-semibold text-slate-900">{c.name}</p>
                    <p className="truncate text-[0.82rem] text-slate-500">Última actividad: {relativeDay(c.lastActivityAt, timezone)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Money
                      amount={c.balance}
                      currency={currency}
                      absolute
                      className={cn('text-[1.05rem] font-bold', amountColor(c.status, c.balance))}
                    />
                    {c.balance.startsWith('-') ? (
                      <span className="inline-flex h-6 items-center rounded-full bg-emerald-50 px-2.5 text-[0.8rem] font-medium text-emerald-700">
                        Saldo a favor
                      </span>
                    ) : (
                      <StatusBadge status={c.status} />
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
        onSaved={(c) => navigate(`/clients/${c.id}`)}
      />
      <AnotarFioSheet open={fioOpen} onOpenChange={setFioOpen} onSaved={reload} />
    </>
  )
}

function EmptyState({ filtered, onNew }: { filtered: boolean; onNew: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-10 text-center shadow-sm ring-1 ring-slate-200/70">
      <span className="flex size-14 items-center justify-center rounded-full bg-accent">
        <Users className="size-7 text-primary" strokeWidth={1.75} aria-hidden="true" />
      </span>
      {filtered ? (
        <p className="text-slate-600">No hay clientes que coincidan.</p>
      ) : (
        <>
          <p className="text-slate-600">Aún no tienes clientes en tu libreta.</p>
          <button type="button" onClick={onNew} className="flex h-12 items-center gap-2 rounded-2xl bg-primary px-5 font-semibold text-primary-foreground">
            <UserPlus className="size-5" aria-hidden="true" /> Agregar el primero
          </button>
        </>
      )}
    </div>
  )
}

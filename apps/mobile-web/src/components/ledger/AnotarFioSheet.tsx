import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarPlus, Loader2, NotebookText, Phone, Search, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  CreateFioSchema,
  FIO_NOTES_MAX,
  addDaysIso,
  endOfMonthIso,
  formatMoney,
  formatMoneyParts,
  localIsoDate,
  sanitizeAmountInput,
  type ClientSummary,
  type CreateFioInput,
  type CreateFioResponse,
} from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { BottomSheet, BottomSheetBody, BottomSheetFooter } from '@/components/ledger/BottomSheet'
import { AiFilledBadge } from '@/components/ledger/AiFilledBadge'
import { DueDatePicker } from '@/components/ledger/DueDatePicker'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { emitLedgerChanged } from '@/lib/ledger-events'
import { zodFieldErrors, type FieldErrors } from '@/lib/form-errors'
import { newIdempotencyKey } from '@/lib/ids'
import { cn } from '@/lib/utils'
import { formatPhone } from '@/lib/whatsapp'

/** Cliente elegido: existente o "rápido" (se crea en la misma transacción del fío). */
export type PickedClient = Pick<ClientSummary, 'id' | 'name' | 'phoneCountryCode' | 'phoneNumber' | 'termDays'>
type Selected = { kind: 'existing'; client: PickedClient } | { kind: 'new'; name: string }

type Field = 'clientId' | 'amount' | 'dueDate' | 'notes'

/** Campo que el asistente de voz puede prellenar. */
export type FioAiField = 'client' | 'amount' | 'dueDate' | 'notes'

/**
 * Valores iniciales (p. ej. desde el asistente de voz, Etapa 4). Los campos en
 * `aiFields` muestran "Completado por IA" hasta que el usuario los edita, y el
 * fío se envía con origin = AI_VOICE y su transcripción (nunca audio).
 */
export interface FioPrefill {
  amount?: string
  dueDate?: string
  notes?: string
  /** Nombre dictado que no coincide con ningún cliente: se ofrece como cliente nuevo. */
  newClientName?: string
  voiceTranscript?: string
  aiFields?: FioAiField[]
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Cliente preseleccionado (desde el detalle o resuelto por voz). */
  client?: PickedClient
  prefill?: FioPrefill
  onSaved?: (res: CreateFioResponse) => void
}

/**
 * "Anotar Nuevo Fío" (RF-04.1). El formulario se monta en cada apertura, así que
 * la idempotencyKey nace al ABRIR el sheet: un reintento por red o un doble toque
 * reusan la misma clave y el backend no duplica.
 */
export function AnotarFioSheet({ open, onOpenChange, client, prefill, onSaved }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <BottomSheet
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title="Anotar Nuevo Fío"
      description="Registra un nuevo cargo a crédito"
    >
      <FioForm
        client={client}
        prefill={prefill}
        onBusyChange={setBusy}
        onClose={() => onOpenChange(false)}
        onSaved={onSaved}
      />
    </BottomSheet>
  )
}

function FioForm({
  client,
  prefill,
  onBusyChange,
  onClose,
  onSaved,
}: Pick<Props, 'client' | 'prefill' | 'onSaved'> & { onBusyChange: (b: boolean) => void; onClose: () => void }) {
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const termFor = (s: Selected | null) =>
    (s?.kind === 'existing' ? s.client.termDays : null) ?? business?.defaultTermDays ?? 7

  // "Hoy" del negocio, fijado al abrir el formulario.
  const [today] = useState(() => localIsoDate(new Date(), business?.timezone ?? 'America/La_Paz'))
  const [selected, setSelected] = useState<Selected | null>(() =>
    client ? { kind: 'existing', client } : prefill?.newClientName ? { kind: 'new', name: prefill.newClientName } : null,
  )
  const [amount, setAmount] = useState(prefill?.amount ?? '')
  const [dueDate, setDueDate] = useState(
    () => prefill?.dueDate ?? addDaysIso(today, termFor(client ? { kind: 'existing', client } : null)),
  )
  const [notes, setNotes] = useState(prefill?.notes ?? '')
  const [aiFields, setAiFields] = useState<ReadonlySet<FioAiField>>(() => new Set(prefill?.aiFields ?? []))
  const humanEdited = (f: FioAiField) =>
    setAiFields((s) => {
      if (!s.has(f)) return s
      const next = new Set(s)
      next.delete(f)
      return next
    })
  const [errors, setErrors] = useState<FieldErrors<Field>>({})
  const [saving, setSavingState] = useState(false)
  const [idempotencyKey] = useState(newIdempotencyKey)
  const amountRef = useRef<HTMLInputElement>(null)
  const setSaving = (b: boolean) => {
    setSavingState(b)
    onBusyChange(b)
  }

  const chips = [
    { label: '7 días', date: addDaysIso(today, 7) },
    { label: '15 días', date: addDaysIso(today, 15) },
    { label: 'Fin de mes', date: endOfMonthIso(today) },
  ]

  function choose(s: Selected) {
    humanEdited('client')
    setSelected(s)
    setDueDate(addDaysIso(today, termFor(s)))
    setErrors((e) => ({ ...e, clientId: undefined }))
    setTimeout(() => amountRef.current?.focus(), 50)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    const input: CreateFioInput = {
      ...(selected?.kind === 'existing' ? { clientId: selected.client.id } : {}),
      ...(selected?.kind === 'new' ? { newClient: { name: selected.name } } : {}),
      amount,
      dueDate,
      notes: notes || undefined,
      idempotencyKey,
      // Basta con que la IA haya propuesto algún campo para trazarlo como AI_VOICE (RNF-05).
      origin: prefill?.aiFields?.length ? 'AI_VOICE' : 'MANUAL',
      voiceTranscript: prefill?.aiFields?.length ? prefill.voiceTranscript : undefined,
    }
    const parsed = CreateFioSchema.safeParse(input)
    if (!parsed.success) {
      const errs = zodFieldErrors<Field | 'newClient'>(parsed.error)
      setErrors({ ...errs, clientId: errs.clientId ?? errs.newClient })
      return
    }
    setSaving(true)
    try {
      const res = await api.post<CreateFioResponse>('/fios', parsed.data)
      toast.success(`Fío de ${formatMoney(res.fio.amount, currency)} anotado a ${res.client.name}`)
      if (res.creditLimitExceeded) {
        toast.warning(`${res.client.name} superó su límite de crédito (saldo ${formatMoney(res.client.balance, currency)}).`)
      }
      onSaved?.(res)
      emitLedgerChanged()
      setSaving(false)
      onClose()
      return
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No se pudo guardar. Intenta de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  const money = formatMoneyParts('0', currency)

  return (
    <>
      <BottomSheetBody>
      <form id="fio-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <section>
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[0.9rem] font-semibold text-slate-900">
              Cliente
              <AiFilledBadge show={aiFields.has('client')} />
            </span>
            {selected ? (
              <button type="button" onClick={() => setSelected(null)} className="min-h-11 text-sm font-medium text-primary">
                Cambiar cliente
              </button>
            ) : null}
          </div>
          {selected ? (
            <SelectedClientCard
              selected={selected}
              onClear={() => {
                humanEdited('client')
                setSelected(null)
              }}
            />
          ) : (
            <ClientPicker onPick={choose} />
          )}
          {errors.clientId ? <p role="alert" className="mt-1.5 px-1 text-sm text-destructive">{errors.clientId}</p> : null}
        </section>

        <section>
          <label htmlFor="fio-amount" className="mb-1.5 block text-[0.9rem] font-semibold text-slate-900">
            Monto
            <AiFilledBadge show={aiFields.has('amount')} />
          </label>
          <div
            className={cn(
              'flex h-16 items-center gap-3 rounded-xl border-2 bg-card px-4 transition focus-within:border-primary/70',
              errors.amount ? 'border-destructive/70' : 'border-slate-200',
            )}
          >
            <span className="money text-xl font-medium text-slate-500">{money.symbol}</span>
            <input
              ref={amountRef}
              id="fio-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(e) => {
                humanEdited('amount')
                setAmount(sanitizeAmountInput(e.target.value))
                setErrors((x) => ({ ...x, amount: undefined }))
              }}
              aria-invalid={Boolean(errors.amount)}
              className="money h-full min-w-0 flex-1 bg-transparent text-[2.1rem] font-bold text-slate-900 outline-none placeholder:text-slate-300"
            />
            {money.code ? <span className="text-base font-medium text-slate-500">{money.code}</span> : null}
          </div>
          {errors.amount ? <p role="alert" className="mt-1.5 px-1 text-sm text-destructive">{errors.amount}</p> : null}
        </section>

        <section>
          <label htmlFor="fio-due" className="mb-1.5 block text-[0.9rem] font-semibold text-slate-900">
            Fecha de vencimiento
            <AiFilledBadge show={aiFields.has('dueDate')} />
          </label>
          <DueDatePicker
            id="fio-due"
            value={dueDate}
            min={today}
            onChange={(d) => {
              humanEdited('dueDate')
              setDueDate(d)
            }}
          />
          <div role="radiogroup" aria-label="Plazos rápidos" className="mt-2 grid grid-cols-3 gap-2">
            {chips.map((c) => {
              const active = c.date === dueDate
              return (
                <button
                  key={c.label}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    humanEdited('dueDate')
                    setDueDate(c.date)
                  }}
                  className={cn(
                    'h-11 rounded-xl border-2 text-[0.9rem] font-medium transition',
                    active ? 'border-primary bg-accent text-primary' : 'border-transparent bg-muted text-slate-800',
                  )}
                >
                  {c.label}
                </button>
              )
            })}
          </div>
        </section>

        <section>
          <label htmlFor="fio-notes" className="mb-1.5 block text-[0.9rem] font-semibold text-slate-900">
            Notas o productos (opcional)
            <AiFilledBadge show={aiFields.has('notes')} />
          </label>
          <div className="flex gap-3 rounded-xl border-2 border-slate-200 bg-card px-3.5 py-2.5 focus-within:border-primary/70">
            <NotebookText className="mt-0.5 size-5 shrink-0 text-slate-500" aria-hidden="true" />
            <textarea
              id="fio-notes"
              rows={2}
              maxLength={FIO_NOTES_MAX}
              value={notes}
              onChange={(e) => {
                humanEdited('notes')
                setNotes(e.target.value)
              }}
              placeholder="Pan, leche, huevos…"
              className="min-h-11 min-w-0 flex-1 resize-none bg-transparent text-[0.95rem] outline-none placeholder:text-slate-400"
            />
          </div>
          <p className="money mt-0.5 text-right text-xs text-slate-500">
            {notes.length}/{FIO_NOTES_MAX}
          </p>
        </section>
      </form>
      </BottomSheetBody>
      <BottomSheetFooter>
        <div className="grid grid-cols-[1fr_1.6fr] gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-12 rounded-xl border-2 border-slate-300 text-base font-semibold text-slate-800 disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="fio-form"
            disabled={saving}
            aria-busy={saving}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-60"
          >
            {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <CalendarPlus className="size-5" aria-hidden="true" />}
            {saving ? 'Guardando…' : 'Guardar Fío'}
          </button>
        </div>
      </BottomSheetFooter>
    </>
  )
}

function SelectedClientCard({ selected, onClear }: { selected: Selected; onClear: () => void }) {
  const name = selected.kind === 'existing' ? selected.client.name : selected.name
  const phone = selected.kind === 'existing' ? formatPhone(selected.client.phoneCountryCode, selected.client.phoneNumber) : null
  return (
    <div className="flex items-center gap-3 rounded-xl bg-muted px-3 py-2">
      <ClientAvatar name={name} seed={selected.kind === 'existing' ? selected.client.id : name} className="size-11 text-base" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.98rem] font-medium text-slate-900">{name}</p>
        {phone ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600">
            <Phone className="size-3.5" aria-hidden="true" /> <span className="money">{phone}</span>
          </p>
        ) : selected.kind === 'new' ? (
          <p className="mt-0.5 text-sm font-medium text-primary">Cliente nuevo · se creará al guardar</p>
        ) : null}
      </div>
      <button type="button" onClick={onClear} aria-label="Quitar cliente" className="flex size-11 items-center justify-center">
        <span className="flex size-7 items-center justify-center rounded-full bg-slate-400 text-white">
          <X className="size-4" strokeWidth={2.5} />
        </span>
      </button>
    </div>
  )
}

/** Buscador de clientes con "+ Crear cliente rápido" cuando no hay coincidencia exacta. */
function ClientPicker({ onPick }: { onPick: (s: Selected) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<ClientSummary[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setLoading(true)
      const qs = new URLSearchParams(q.trim() ? { search: q.trim() } : {})
      api
        .get<ClientSummary[]>(`/clients?${qs}`, { signal: ctrl.signal })
        .then((r) => setResults(r.slice(0, 6)))
        .catch(() => undefined)
        .finally(() => setLoading(false))
    }, 220)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [q])

  const name = q.trim()
  const exact = results.some((r) => r.name.toLowerCase() === name.toLowerCase())

  return (
    <div>
      <div className="flex h-12 items-center gap-3 rounded-xl border-2 border-slate-200 bg-card px-3.5 focus-within:border-primary/70">
        <Search className="size-5 text-slate-500" aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar cliente por nombre o teléfono…"
          aria-label="Buscar cliente"
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400"
        />
        {loading ? <Loader2 className="size-4 animate-spin text-slate-400" aria-hidden="true" /> : null}
      </div>
      <ul className="mt-2 space-y-1" aria-label="Resultados">
        {name.length >= 2 && !exact ? (
          <li>
            <button
              type="button"
              onClick={() => onPick({ kind: 'new', name })}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[0.95rem] text-primary hover:bg-accent"
            >
              <UserPlus className="size-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate font-medium">+ Crear cliente rápido “{name}”</span>
            </button>
          </li>
        ) : null}
        {results.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onPick({ kind: 'existing', client: c })}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-muted"
            >
              <ClientAvatar name={c.name} seed={c.id} className="size-10 text-sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{c.name}</span>
                {c.phoneNumber ? (
                  <span className="money block text-sm text-slate-500">{formatPhone(c.phoneCountryCode, c.phoneNumber)}</span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

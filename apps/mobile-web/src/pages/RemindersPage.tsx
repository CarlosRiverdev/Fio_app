import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  CheckCheck,
  ChevronRight,
  CircleCheckBig,
  Clock3,
  Pencil,
  Phone,
  PhoneOff,
  RotateCcw,
  Search,
  SkipForward,
  Smile,
  TriangleAlert,
  User,
  Users,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  WHATSAPP_TEMPLATE_META,
  WHATSAPP_TEMPLATE_TONES,
  buildWhatsappUrl,
  localIsoDate,
  whatsappTemplateToneSchema,
  type BulkReminderCandidate,
  type ClientStatement,
  type WhatsappTemplate,
  type WhatsappTemplateTone,
} from '@fio/shared'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { BottomSheet, BottomSheetBody } from '@/components/ledger/BottomSheet'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { amountColor } from '@/lib/client-display'
import { clockTime } from '@/lib/dates'
import { useBack } from '@/lib/navigation'
import { candidateFromStatement, renderReminder, templateBody } from '@/lib/reminder'
import { cn } from '@/lib/utils'
import { formatPhone } from '@/lib/whatsapp'

type Mode = 'single' | 'bulk'
type BulkPhase = 'select' | 'run' | 'done'

/**
 * Enviar Recordatorio (RF-06.2 / RF-06.3) fiel a enviarRecordatorio.jpg.
 * Individual: cliente → tono recomendado → vista previa editable → wa.me.
 * Cobro masivo: cola guiada; cada "Abrir y Enviar" abre WhatsApp, registra el
 * envío en /reminders/log y avanza al siguiente cliente hasta el resumen.
 */
export function RemindersPage() {
  const back = useBack('/')
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const timezone = business?.timezone ?? 'America/La_Paz'
  const businessName = business?.name ?? 'nuestro negocio'
  const [params] = useSearchParams()
  const presetClientId = params.get('clientId')
  const presetTone = whatsappTemplateToneSchema.safeParse(params.get('tone')).data ?? null

  const [templates, setTemplates] = useState<WhatsappTemplate[] | null>(null)
  const [candidates, setCandidates] = useState<BulkReminderCandidate[] | null>(null)
  const [extra, setExtra] = useState<BulkReminderCandidate | null>(null) // cliente sin deuda abierto por enlace
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'bulk' ? 'bulk' : 'single')

  // Individual
  const [clientId, setClientId] = useState<string | null>(presetClientId)
  // Tono elegido a mano para UN cliente (el de la URL aplica sólo al cliente precargado).
  const [toneChoice, setToneChoice] = useState<{ clientId: string | null; tone: WhatsappTemplateTone } | null>(
    presetTone ? { clientId: presetClientId, tone: presetTone } : null,
  )
  // Texto editado para un envío concreto (cliente + tono); nunca toca la plantilla global.
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  // Cobro masivo
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [phase, setPhase] = useState<BulkPhase>('select')
  const [queue, setQueue] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [sent, setSent] = useState<string[]>([])

  useEffect(() => {
    const ctrl = new AbortController()
    Promise.all([
      api.get<WhatsappTemplate[]>('/whatsapp-templates', { signal: ctrl.signal }),
      api.get<BulkReminderCandidate[]>('/reminders/candidates', { signal: ctrl.signal }),
    ])
      .then(([t, c]) => {
        setTemplates(t)
        setCandidates(c)
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof ApiError ? e.message : 'No se pudo cargar la información.')
      })
    return () => ctrl.abort()
  }, [])

  // Cliente precargado que no tiene deuda: se carga su ficha para poder escribirle igual.
  useEffect(() => {
    if (!candidates || !presetClientId || candidates.some((c) => c.clientId === presetClientId)) return
    const ctrl = new AbortController()
    api
      .get<ClientStatement>(`/clients/${presetClientId}`, { signal: ctrl.signal })
      .then((s) => setExtra(candidateFromStatement(s, localIsoDate(new Date(), timezone))))
      .catch(() => setClientId(null))
    return () => ctrl.abort()
  }, [candidates, presetClientId, timezone])

  const all = useMemo(() => (candidates ? (extra ? [...candidates, extra] : candidates) : null), [candidates, extra])
  const bulkList = useMemo(() => {
    const due = (candidates ?? []).filter((c) => c.priority !== 'UP_TO_DATE')
    return [...due.filter((c) => c.hasPhone), ...due.filter((c) => !c.hasPhone)]
  }, [candidates])
  const byId = useMemo(() => new Map((all ?? []).map((c) => [c.clientId, c])), [all])

  // Selección por defecto del cobro masivo: con teléfono y aún no recordados hoy.
  const defaultSelected = useMemo(() => new Set(bulkList.filter((c) => c.hasPhone && !c.remindedToday).map((c) => c.clientId)), [bulkList])
  const selectedSet = selected ?? defaultSelected
  // Sin cliente precargado: el más urgente con teléfono (o el primero).
  const singleId = clientId ?? (candidates?.find((c) => c.hasPhone) ?? candidates?.[0])?.clientId ?? null

  const current: BulkReminderCandidate | null =
    mode === 'single'
      ? (singleId ? byId.get(singleId) : null) ?? null
      : phase === 'run'
        ? byId.get(queue[index] ?? '') ?? null
        : bulkList.find((c) => selectedSet.has(c.clientId)) ?? null
  const currentId = current?.clientId ?? null

  // Al cambiar de cliente se usa su tono recomendado salvo elección manual para ese mismo cliente.
  const tone: WhatsappTemplateTone =
    current && toneChoice?.clientId === current.clientId ? toneChoice.tone : current?.recommendedTone ?? 'FRIENDLY'
  const editKey = `${currentId}|${tone}`
  const customText = edit?.key === editKey ? edit.text : null
  const setCustomText = (text: string | null) => setEdit(text === null ? null : { key: editKey, text })

  const rendered = current ? renderReminder(templateBody(templates, tone), current, { businessName, currency }) : ''
  const message = customText ?? rendered
  const url = current && message.trim() ? buildWhatsappUrl(current.phoneCountryCode, current.phoneNumber, message) : null

  function logSend(c: BulkReminderCandidate) {
    void api.post('/reminders/log', { clientId: c.clientId, tone, messagePreview: message.slice(0, 1000) }).catch(() => undefined)
    setCandidates((list) => list?.map((x) => (x.clientId === c.clientId ? { ...x, remindedToday: true, lastRemindedAt: new Date().toISOString() } : x)) ?? list)
  }

  function onSend() {
    if (!current || !url) return
    logSend(current)
    if (mode === 'bulk' && phase === 'run') {
      setSent((s) => [...s, current.clientId])
      // Se avanza tras ceder el turno al navegador para que el enlace se abra primero.
      setTimeout(() => advance(), 0)
    }
  }

  function advance() {
    setIndex((i) => {
      const next = i + 1
      if (next >= queue.length) setPhase('done')
      return next
    })
  }

  function startQueue() {
    const ids = bulkList.filter((c) => c.hasPhone && selectedSet.has(c.clientId)).map((c) => c.clientId)
    if (ids.length === 0) return
    setQueue(ids)
    setIndex(0)
    setSent([])
    setPhase('run')
  }

  function resetBulk() {
    setPhase('select')
    setQueue([])
    setIndex(0)
    setSent([])
    setSelected(null)
  }

  const selectedCount = bulkList.filter((c) => c.hasPhone && selectedSet.has(c.clientId)).length
  const showComposer = current !== null && !(mode === 'bulk' && phase === 'done')
  const loading = all === null && !error

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <header className="sticky top-0 z-30 grid grid-cols-[2.75rem_1fr_2.75rem] items-center bg-background/95 px-3 pt-[calc(0.5rem+var(--safe-top))] pb-2 backdrop-blur">
        <button type="button" onClick={back} aria-label="Volver" className="flex size-11 items-center justify-center rounded-full text-slate-800 hover:bg-muted">
          <ArrowLeft className="size-6" />
        </button>
        <div className="min-w-0 text-center">
          <h1 className="truncate text-[1.2rem] leading-tight font-bold text-slate-900">Enviar Recordatorio</h1>
          <p className="truncate text-[0.9rem] text-slate-500">Cobro rápido por WhatsApp</p>
        </div>
        <span />
      </header>

      <main className="flex-1 space-y-6 px-4 pt-3 pb-4">
        {/* 1. Destinatarios */}
        <section aria-labelledby="sec-dest">
          <SectionTitle id="sec-dest" n={1} title="Destinatarios" subtitle="Selecciona a quién enviar el recordatorio" />
          <div role="radiogroup" aria-label="Modo de envío" className="mt-3 grid grid-cols-2 gap-2.5">
            <ModeButton active={mode === 'single'} onClick={() => setMode('single')} icon={<User className="size-6" strokeWidth={1.75} />}>
              <span className="block text-[clamp(0.9rem,4.2vw,0.98rem)] leading-tight font-semibold">Enviar a un cliente</span>
            </ModeButton>
            <ModeButton active={mode === 'bulk'} onClick={() => setMode('bulk')} icon={<Users className="size-6" strokeWidth={1.75} />}>
              <span className="block text-[clamp(0.9rem,4.2vw,0.98rem)] leading-tight font-semibold whitespace-nowrap">Cobro masivo</span>
              <span className={cn('block text-[0.78rem] leading-tight', mode === 'bulk' ? 'text-white/85' : 'text-slate-500')}>Vencidos / Por vencer</span>
            </ModeButton>
          </div>

          <div className="mt-3">
            {error ? (
              <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
            ) : loading ? (
              <Skeleton className="h-24 rounded-2xl" />
            ) : mode === 'single' ? (
              current ? (
                <>
                  <RecipientCard client={current} currency={currency} onClick={() => setPickerOpen(true)} />
                  {!current.hasPhone ? <NoPhoneNotice client={current} /> : null}
                </>
              ) : (
                <EmptyBox text="Nadie te debe por ahora. 🎉" />
              )
            ) : phase === 'select' ? (
              bulkList.length === 0 ? (
                <EmptyBox text="No hay clientes vencidos ni por vencer. ✅" />
              ) : (
                <BulkSelectList
                  items={bulkList}
                  currency={currency}
                  selected={selectedSet}
                  onToggle={(id) =>
                    setSelected((s) => {
                      const next = new Set(s ?? defaultSelected)
                      if (next.has(id)) next.delete(id)
                      else next.add(id)
                      return next
                    })
                  }
                />
              )
            ) : phase === 'run' && current ? (
              <QueueProgress index={index} total={queue.length} client={current} currency={currency} onSkip={advance} />
            ) : (
              <BulkSummary
                sent={sent.map((id) => byId.get(id)).filter((c): c is BulkReminderCandidate => Boolean(c))}
                skipped={queue.filter((id) => !sent.includes(id)).map((id) => byId.get(id)).filter((c): c is BulkReminderCandidate => Boolean(c))}
                noPhone={bulkList.filter((c) => !c.hasPhone)}
                onRestart={resetBulk}
              />
            )}
          </div>
        </section>

        {showComposer ? (
          <>
            {/* 2. Plantilla */}
            <section aria-labelledby="sec-tpl">
              <SectionTitle id="sec-tpl" n={2} title="Plantilla de mensaje" subtitle="Elige un tono para tu recordatorio" />
              <div role="radiogroup" aria-label="Tono del mensaje" className="mt-3 grid grid-cols-3 gap-2.5">
                {WHATSAPP_TEMPLATE_TONES.map((t) => (
                  <ToneCard
                    key={t}
                    tone={t}
                    active={t === tone}
                    recommended={current?.recommendedTone === t}
                    onClick={() => {
                      setToneChoice({ clientId: currentId, tone: t })
                      setEdit(null)
                    }}
                  />
                ))}
              </div>
            </section>

            {/* 3. Vista previa */}
            <section aria-labelledby="sec-preview">
              <SectionTitle id="sec-preview" n={3} title="Vista previa del mensaje" subtitle="Así se verá en WhatsApp" />
              <MessagePreview
                key={`${currentId}-${tone}`}
                text={message}
                edited={customText !== null}
                timezone={timezone}
                onChange={setCustomText}
                onReset={() => setCustomText(null)}
                original={rendered}
              />
            </section>
          </>
        ) : null}
      </main>

      {/* CTA fijo abajo: siempre al alcance del pulgar. */}
      {!loading && !error && !(mode === 'bulk' && phase === 'done') ? (
        <div className="sticky bottom-0 z-20 bg-linear-to-t from-background via-background to-background/0 px-4 pt-3 pb-[calc(0.75rem+var(--safe-bottom))]">
          {mode === 'bulk' && phase === 'select' ? (
            <button
              type="button"
              onClick={startQueue}
              disabled={selectedCount === 0}
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#047857] text-[1.05rem] font-semibold text-white shadow-md shadow-emerald-700/30 transition active:scale-[0.99] disabled:opacity-50"
            >
              <Users className="size-6" strokeWidth={1.9} aria-hidden="true" />
              {selectedCount === 0 ? 'Selecciona al menos un cliente' : `Comenzar cobro (${selectedCount} ${selectedCount === 1 ? 'cliente' : 'clientes'})`}
            </button>
          ) : url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onSend}
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#047857] text-[1.05rem] font-semibold text-white shadow-md shadow-emerald-700/30 transition active:scale-[0.99]"
            >
              <WhatsAppIcon className="size-7 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="truncate">
                Abrir y Enviar en WhatsApp{mode === 'bulk' ? <span className="money"> ({index + 1}/{queue.length})</span> : null}
              </span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#047857] text-[1.05rem] font-semibold text-white opacity-50"
            >
              <WhatsAppIcon className="size-7" strokeWidth={1.9} aria-hidden="true" />
              {current && !current.hasPhone ? 'Sin teléfono para WhatsApp' : 'Abrir y Enviar en WhatsApp'}
            </button>
          )}
        </div>
      ) : null}

      <ClientPickerSheet
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        items={all ?? []}
        currency={currency}
        selectedId={singleId}
        onPick={(c) => {
          setClientId(c.clientId)
          setPickerOpen(false)
        }}
      />
    </div>
  )
}

function SectionTitle({ id, n, title, subtitle }: { id: string; n: number; title: string; subtitle: string }) {
  return (
    <div>
      <h2 id={id} className="text-[1.2rem] leading-tight font-bold text-slate-900">
        {n}. {title}
      </h2>
      <p className="mt-0.5 text-[0.92rem] text-slate-500">{subtitle}</p>
    </div>
  )
}

function ModeButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'flex min-h-[3.75rem] min-w-0 items-center gap-2 rounded-2xl px-2.5 py-2 text-left transition active:scale-[0.98]',
        active ? 'bg-[#047857] text-white shadow-md shadow-emerald-700/25' : 'bg-card text-slate-900 ring-1 ring-slate-200',
      )}
    >
      <span aria-hidden="true" className="shrink-0">
        {icon}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  )
}

function RecipientCard({ client: c, currency, onClick }: { client: BulkReminderCandidate; currency: string; onClick: () => void }) {
  const phone = formatPhone(c.phoneCountryCode, c.phoneNumber)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Destinatario: ${c.name}. Cambiar cliente`}
      className="flex w-full items-center gap-3.5 rounded-2xl bg-card p-3.5 text-left shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50"
    >
      <ClientAvatar name={c.name} seed={c.clientId} className="size-16 text-xl" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[1.08rem] font-semibold text-slate-900">{c.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[0.92rem] text-slate-500">
          {phone ? <Phone className="size-4 shrink-0" aria-hidden="true" /> : <PhoneOff className="size-4 shrink-0" aria-hidden="true" />}
          <span className={cn('truncate', phone && 'money')}>{phone ?? 'Sin teléfono'}</span>
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <StatusBadge status={c.status} />
          <Money amount={c.balance} currency={currency} className={cn('text-[0.92rem] font-semibold', amountColor(c.status, c.balance))} />
        </div>
      </div>
      <ChevronRight className="size-6 shrink-0 text-slate-500" aria-hidden="true" />
    </button>
  )
}

function NoPhoneNotice({ client }: { client: BulkReminderCandidate }) {
  return (
    <div role="alert" className="mt-2.5 flex items-start gap-2.5 rounded-xl bg-amber-50 px-3 py-2.5 text-[0.92rem] text-amber-900">
      <PhoneOff className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0">
        {client.name} no tiene teléfono registrado, por eso no se puede abrir WhatsApp.{' '}
        <Link to={`/clients/${client.clientId}`} className="inline-flex min-h-11 items-center font-semibold text-amber-800 underline">
          Agregar teléfono
        </Link>
      </p>
    </div>
  )
}

function EmptyBox({ text }: { text: string }) {
  return <p className="rounded-2xl bg-card px-4 py-6 text-center text-[0.95rem] text-slate-600 ring-1 ring-slate-200/70">{text}</p>
}

function BulkSelectList({
  items,
  currency,
  selected,
  onToggle,
}: {
  items: BulkReminderCandidate[]
  currency: string
  selected: Set<string>
  onToggle: (id: string) => void
}) {
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-slate-200/70">
      {items.map((c) => {
        const id = `bulk-${c.clientId}`
        return (
          <li key={c.clientId}>
            <label htmlFor={id} className={cn('flex min-h-16 items-center gap-3 px-3 py-2.5', c.hasPhone ? 'cursor-pointer active:bg-slate-50' : 'opacity-60')}>
              <Checkbox id={id} checked={c.hasPhone && selected.has(c.clientId)} disabled={!c.hasPhone} onCheckedChange={() => onToggle(c.clientId)} />
              <ClientAvatar name={c.name} seed={c.clientId} className="size-10 text-sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.95rem] font-semibold text-slate-900">{c.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  {c.hasPhone ? (
                    <StatusBadge status={c.status} className="h-5 px-2 text-[0.72rem]" />
                  ) : (
                    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-slate-100 px-2 text-[0.72rem] font-medium whitespace-nowrap text-slate-600">
                      <PhoneOff className="size-3" aria-hidden="true" /> Sin teléfono (omitido)
                    </span>
                  )}
                  {c.remindedToday ? (
                    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-50 px-2 text-[0.72rem] font-medium text-emerald-700">
                      <CheckCheck className="size-3" aria-hidden="true" /> Recordado hoy
                    </span>
                  ) : null}
                </span>
              </span>
              <Money amount={c.balance} currency={currency} className={cn('shrink-0 text-[0.92rem] font-bold', amountColor(c.status, c.balance))} />
            </label>
          </li>
        )
      })}
    </ul>
  )
}

function QueueProgress({
  index,
  total,
  client,
  currency,
  onSkip,
}: {
  index: number
  total: number
  client: BulkReminderCandidate
  currency: string
  onSkip: () => void
}) {
  const pct = Math.round((index / total) * 100)
  return (
    <div className="rounded-2xl bg-card p-3.5 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[0.95rem] font-semibold text-slate-900" aria-live="polite">
          Cliente <span className="money">{index + 1} de {total}</span>: {client.name}
        </p>
        <button type="button" onClick={onSkip} className="-mr-1 flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[0.88rem] font-medium text-slate-600 hover:bg-muted">
          <SkipForward className="size-4" aria-hidden="true" /> Omitir
        </button>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={index} aria-label="Progreso del cobro masivo">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <ClientAvatar name={client.name} seed={client.clientId} className="size-12 text-base" />
        <div className="min-w-0 flex-1">
          <p className="money truncate text-[0.88rem] text-slate-500">{formatPhone(client.phoneCountryCode, client.phoneNumber)}</p>
          <StatusBadge status={client.status} className="mt-1" />
        </div>
        <Money amount={client.balance} currency={currency} className={cn('shrink-0 text-[1rem] font-bold', amountColor(client.status, client.balance))} />
      </div>
    </div>
  )
}

function BulkSummary({
  sent,
  skipped,
  noPhone,
  onRestart,
}: {
  sent: BulkReminderCandidate[]
  skipped: BulkReminderCandidate[]
  noPhone: BulkReminderCandidate[]
  onRestart: () => void
}) {
  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-accent">
          <CircleCheckBig className="size-7 text-primary" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <p className="text-[1.1rem] font-bold text-slate-900">¡Cobro masivo completado!</p>
        <p className="-mt-1 text-[0.95rem] text-slate-600">
          Abriste WhatsApp para <span className="money font-semibold">{sent.length}</span> {sent.length === 1 ? 'cliente' : 'clientes'}.
        </p>
      </div>
      <SummaryGroup title="Enviados" items={sent} tone="text-emerald-700" />
      <SummaryGroup title="Omitidos" items={skipped} tone="text-slate-600" />
      <SummaryGroup title="Sin teléfono (omitidos)" items={noPhone} tone="text-amber-700" />
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button type="button" onClick={onRestart} className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border-2 border-slate-300 font-semibold text-slate-800">
          <RotateCcw className="size-4" aria-hidden="true" /> Nueva ronda
        </button>
        <Link to="/" replace className="flex h-12 items-center justify-center rounded-2xl bg-primary font-semibold text-primary-foreground">
          Ir al inicio
        </Link>
      </div>
    </div>
  )
}

function SummaryGroup({ title, items, tone }: { title: string; items: BulkReminderCandidate[]; tone: string }) {
  if (items.length === 0) return null
  return (
    <div className="mt-3">
      <p className={cn('text-[0.8rem] font-semibold uppercase', tone)}>
        {title} (<span className="money">{items.length}</span>)
      </p>
      <p className="mt-0.5 text-[0.92rem] break-words text-slate-700">{items.map((c) => c.name).join(', ')}</p>
    </div>
  )
}

const TONE_ICON: Record<WhatsappTemplateTone, ReactNode> = {
  FRIENDLY: <Smile className="size-8 text-primary" strokeWidth={1.75} />,
  DUE_TODAY: <Clock3 className="size-8 text-slate-700" strokeWidth={1.75} />,
  URGENT: <TriangleAlert className="size-8 text-red-600" strokeWidth={1.75} />,
}

function ToneCard({ tone, active, recommended, onClick }: { tone: WhatsappTemplateTone; active: boolean; recommended: boolean; onClick: () => void }) {
  const meta = WHATSAPP_TEMPLATE_META[tone]
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'relative flex min-h-[6.5rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl bg-card px-1 py-3 text-center transition active:scale-[0.98]',
        active ? 'ring-2 ring-primary' : 'shadow-sm ring-1 ring-slate-200',
      )}
    >
      <span aria-hidden="true">{TONE_ICON[tone]}</span>
      <span className="text-[0.98rem] leading-tight font-semibold text-slate-900">{meta.label}</span>
      <span className="text-[0.8rem] leading-tight text-slate-500">{meta.hint}</span>
      {recommended ? <span className="sr-only">(recomendado)</span> : null}
      {recommended ? <span aria-hidden="true" className="absolute top-2 right-2 size-2 rounded-full bg-primary" title="Recomendado" /> : null}
    </button>
  )
}

function MessagePreview({
  text,
  edited,
  timezone,
  original,
  onChange,
  onReset,
}: {
  text: string
  edited: boolean
  timezone: string
  original: string
  onChange: (v: string) => void
  onReset: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [time] = useState(() => clockTime(new Date(), timezone))
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (editing) ref.current?.focus()
  }, [editing])

  return (
    <div className="mt-3">
      {editing ? (
        <div className="rounded-2xl bg-card p-2 ring-2 ring-primary/60">
          <label htmlFor="reminder-text" className="sr-only">
            Texto del mensaje
          </label>
          <textarea
            id="reminder-text"
            ref={ref}
            value={text}
            maxLength={1000}
            rows={6}
            onChange={(e) => onChange(e.target.value)}
            className="w-full resize-none bg-transparent p-2 text-[1rem] leading-relaxed text-slate-900 outline-none"
          />
          <p className="px-2 text-[0.8rem] text-slate-500">Sólo cambia este envío; tu plantilla guardada no se modifica.</p>
        </div>
      ) : (
        <div className="relative ml-4 rounded-2xl rounded-tr-sm bg-[#E7F8E3] px-4 pt-3 pb-2 shadow-sm">
          <p className="text-[1rem] leading-relaxed break-words whitespace-pre-wrap text-slate-900">{text || '…'}</p>
          <p className="mt-1 flex items-center justify-end gap-1 text-[0.78rem] text-slate-500">
            {edited ? <span className="mr-auto text-[0.75rem] text-slate-500 italic">Editado</span> : null}
            <span className="money">{time}</span>
            <CheckCheck className="size-4 text-sky-500" aria-hidden="true" />
          </p>
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-end gap-2">
        {edited && text !== original ? (
          <button type="button" onClick={onReset} className="flex min-h-11 items-center gap-1 rounded-xl px-2 text-[0.88rem] font-medium text-slate-500 hover:bg-muted">
            <RotateCcw className="size-4" aria-hidden="true" /> Restablecer plantilla
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="flex h-12 items-center gap-2 rounded-2xl border border-slate-300 bg-card px-4 text-[0.98rem] font-semibold text-slate-900 active:scale-[0.98]"
        >
          <Pencil className="size-5" aria-hidden="true" /> {editing ? 'Listo' : 'Editar texto'}
        </button>
      </div>
    </div>
  )
}

function ClientPickerSheet({
  open,
  onOpenChange,
  items,
  currency,
  selectedId,
  onPick,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  items: BulkReminderCandidate[]
  currency: string
  selectedId: string | null
  onPick: (c: BulkReminderCandidate) => void
}) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Elegir cliente" description="Vencidos primero">
      <BottomSheetBody>
        <PickerList items={items} currency={currency} selectedId={selectedId} onPick={onPick} />
      </BottomSheetBody>
    </BottomSheet>
  )
}

/** Contenido del selector: vive dentro del sheet (que se desmonta al cerrar), así la búsqueda se limpia en cada apertura. */
function PickerList({
  items,
  currency,
  selectedId,
  onPick,
}: {
  items: BulkReminderCandidate[]
  currency: string
  selectedId: string | null
  onPick: (c: BulkReminderCandidate) => void
}) {
  const [q, setQ] = useState('')
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const digits = q.replace(/\D/g, '')
  const filtered = items.filter((c) => !q.trim() || norm(c.name).includes(norm(q.trim())) || (digits.length >= 3 && (c.phoneNumber ?? '').includes(digits)))
  return (
    <div className="space-y-3">
      <div className="flex h-11 items-center gap-2.5 rounded-xl bg-muted px-3.5 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60">
        <Search className="size-[1.15rem] shrink-0 text-slate-500" aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre o teléfono…"
          aria-label="Buscar cliente"
          className="h-full min-w-0 flex-1 bg-transparent text-[0.95rem] outline-none placeholder:text-slate-400"
        />
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-2xl bg-muted px-4 py-6 text-center text-[0.95rem] text-slate-600">{q ? 'Nadie coincide con la búsqueda.' : 'Nadie te debe por ahora.'}</p>
      ) : (
        <ul className="space-y-1">
          {filtered.map((c) => (
            <li key={c.clientId}>
              <button
                type="button"
                onClick={() => onPick(c)}
                aria-current={c.clientId === selectedId}
                className={cn('flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-muted', c.clientId === selectedId && 'bg-accent')}
              >
                <ClientAvatar name={c.name} seed={c.clientId} className="size-10 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.95rem] font-semibold text-slate-900">{c.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <StatusBadge status={c.status} className="h-5 px-2 text-[0.72rem]" />
                    {!c.hasPhone ? <span className="text-[0.75rem] text-slate-400">Sin teléfono</span> : null}
                  </span>
                </span>
                <Money amount={c.balance} currency={currency} className={cn('shrink-0 text-[0.95rem] font-bold', amountColor(c.status, c.balance))} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

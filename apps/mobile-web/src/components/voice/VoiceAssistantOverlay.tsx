import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CreditCard, Keyboard, Mic, Phone, Plus, RotateCcw, Sparkles, UserPlus, Wallet } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  VOICE_TRANSCRIPT_MAX_LENGTH,
  VoiceParseStatus,
  localIsoDate,
  type ParseVoiceResponse,
  type VoiceMatchedClient,
} from '@fio/shared'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { useAuth } from '@/auth/auth-context'
import { detectSpeechMode, useSpeechRecognition } from '@/hooks/use-speech-recognition'
import { api, ApiError } from '@/lib/api-client'
import { amountColor } from '@/lib/client-display'
import { formatIsoDate } from '@/lib/dates'
import { buildReminderText } from '@/lib/reminder'
import { cn } from '@/lib/utils'
import { formatPhone, whatsappUrl } from '@/lib/whatsapp'
import { useVoiceActions } from './voice-actions-context'
import {
  routeVoiceResponse,
  stepForClient,
  stepForNewClient,
  type ActionIntent,
  type PaymentPrefillState,
  type VoiceStep,
} from './voice-routing'

type Phase =
  | { kind: 'listening' }
  | { kind: 'typing' }
  | { kind: 'processing' }
  | { kind: 'disambiguate'; res: ParseVoiceResponse; intent: ActionIntent; candidates: VoiceMatchedClient[]; spokenName: string | null }
  | { kind: 'query'; client: VoiceMatchedClient }
  | { kind: 'reminder'; client: VoiceMatchedClient }
  | { kind: 'payment-pick'; prefill: PaymentPrefillState; spokenName: string | null }
  | { kind: 'error'; message: string }

const INTENT_QUESTION: Record<ActionIntent, string> = {
  CREATE_FIO: 'fiar',
  REGISTER_PAYMENT: 'cobrar',
  QUERY_BALANCE: 'consultar',
  SEND_REMINDER: 'recordar',
}

/**
 * Asistente de voz (RF-05) fiel a ecuchando.jpg. Human-in-the-loop: nunca
 * guarda nada; abre formularios prellenados o muestra tarjetas de consulta.
 */
export function VoiceAssistantOverlay({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { openFio, openPayPicker } = useVoiceActions()
  const currency = useCurrency()
  const [phase, setPhase] = useState<Phase>(() => (detectSpeechMode() === 'text' ? { kind: 'typing' } : { kind: 'listening' }))
  const requestRef = useRef<AbortController | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const execute = useCallback(
    (step: VoiceStep, res: ParseVoiceResponse) => {
      const lowConfidence = res.status === VoiceParseStatus.LOW_CONFIDENCE && res.fallbackReason
      switch (step.kind) {
        case 'fio':
          onClose()
          openFio(step.client, step.prefill)
          if (lowConfidence) toast.warning(res.fallbackReason)
          return
        case 'payment':
          onClose()
          navigate(`/clients/${step.clientId}/pay`, { state: { prefill: step.prefill } })
          if (lowConfidence) toast.warning(res.fallbackReason)
          return
        case 'payment-pick':
          return setPhase({ kind: 'payment-pick', prefill: step.prefill, spokenName: step.spokenName })
        case 'disambiguate':
          return setPhase({ kind: 'disambiguate', res, intent: step.intent, candidates: step.candidates, spokenName: step.spokenName })
        case 'query':
          return setPhase({ kind: 'query', client: step.client })
        case 'reminder':
          return setPhase({ kind: 'reminder', client: step.client })
        case 'error':
          return setPhase({ kind: 'error', message: step.message })
      }
    },
    [navigate, onClose, openFio],
  )

  const submit = useCallback(
    async (text: string) => {
      const transcript = text.trim()
      if (transcript.length < 2 || requestRef.current) return // sin envíos duplicados
      setPhase({ kind: 'processing' })
      const ctrl = new AbortController()
      requestRef.current = ctrl
      try {
        const res = await api.post<ParseVoiceResponse>('/voice-ai/parse', { transcript }, { signal: ctrl.signal })
        if (ctrl.signal.aborted) return
        execute(routeVoiceResponse(res), res)
      } catch (e) {
        if (ctrl.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return
        const message =
          e instanceof ApiError
            ? e.status === 429
              ? 'Hiciste muchas consultas seguidas. Espera un minuto o registra a mano.'
              : e.status === 0
                ? 'Sin conexión con el servidor. Revisa tu internet o registra a mano.'
                : e.message
            : 'El asistente no respondió. Inténtalo de nuevo o registra a mano.'
        setPhase({ kind: 'error', message })
      } finally {
        if (requestRef.current === ctrl) requestRef.current = null
      }
    },
    [execute],
  )

  const speech = useSpeechRecognition({ onNaturalEnd: (t) => void submit(t) })
  const { start: startSpeech, stop: stopSpeech } = speech

  // Al abrir: escuchar de inmediato (si no hay voz, la fase inicial ya es 'typing').
  // Idempotente: arranca al montar y detiene al desmontar (seguro con StrictMode,
  // que monta/desmonta/monta en desarrollo). Refs = funciones más recientes sin
  // re-ejecutar el efecto cuando cambian.
  const speechRef = useRef(speech)
  useEffect(() => {
    speechRef.current = speech
  })
  useEffect(() => {
    const s = speechRef.current
    if (s.mode !== 'text') void s.start()
    return () => {
      void speechRef.current.stop()
    }
  }, [])

  // Si el hook cae a modo texto mientras escucha (sin permiso / sin soporte), se muestra el editor.
  const view: Phase = phase.kind === 'listening' && speech.mode === 'text' ? { kind: 'typing' } : phase

  useEffect(() => {
    if (view.kind === 'typing') textareaRef.current?.focus()
  }, [view.kind])

  const cancel = useCallback(async () => {
    requestRef.current?.abort()
    requestRef.current = null
    await stopSpeech()
    onClose()
  }, [onClose, stopSpeech])

  // Escape = Cancelar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void cancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancel])

  const processNow = async () => {
    await stopSpeech()
    void submit(speech.transcript)
  }
  const editText = async () => {
    await speech.switchToText()
    setPhase({ kind: 'typing' })
  }
  const retryVoice = async () => {
    const mode = speech.switchToVoice()
    if (mode === 'text') return setPhase({ kind: 'typing' })
    setPhase({ kind: 'listening' })
    await startSpeech(mode)
  }
  const manual = (target: 'fio' | 'pay') => {
    onClose()
    if (target === 'fio') openFio()
    else openPayPicker()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Asistente de voz">
      <button
        type="button"
        aria-label="Cerrar asistente"
        tabIndex={-1}
        onClick={() => void cancel()}
        className="absolute inset-0 cursor-default bg-slate-900/50 backdrop-blur-[1px] animate-in fade-in-0"
      />
      <section className="relative mx-3 mb-[calc(0.75rem+var(--safe-bottom))] w-full max-w-md rounded-3xl bg-card px-5 pt-6 pb-4 shadow-2xl ring-1 ring-emerald-500/40 animate-in fade-in-0 slide-in-from-bottom-6">
        {view.kind === 'listening' ? (
          <>
            <MicHero active={speech.listening} />
            <p className="mt-3 text-center text-[0.92rem] text-slate-500" aria-live="polite">
              {speech.listening ? 'Escuchando...' : 'Preparando micrófono...'}
            </p>
            <p className="mt-1.5 min-h-[3.75rem] text-center text-[1.3rem] leading-snug font-bold text-slate-900 break-words" aria-live="polite">
              {speech.transcript ? `${speech.transcript}…` : <span className="font-medium text-slate-400">Di, por ejemplo: «Fíale 50 a Carlos López para 7 días»</span>}
            </p>
            <Dots />
            {speech.notice ? <p className="mt-2 text-center text-sm text-amber-700">{speech.notice}</p> : null}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <SecondaryButton onClick={() => void cancel()}>Cancelar</SecondaryButton>
              <PrimaryButton onClick={() => void processNow()} disabled={speech.transcript.trim().length < 2}>
                Procesar ahora
              </PrimaryButton>
            </div>
            <TextLink onClick={() => void editText()} icon={<Keyboard className="size-4" />}>
              Escribir comando
            </TextLink>
          </>
        ) : view.kind === 'typing' ? (
          <>
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                <Keyboard className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[1.1rem] font-bold text-slate-900">Escribe el comando</h2>
                <p className="text-[0.85rem] text-slate-500">Como lo dirías en voz alta</p>
              </div>
            </div>
            {speech.notice ? <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{speech.notice}</p> : null}
            <textarea
              ref={textareaRef}
              rows={3}
              maxLength={VOICE_TRANSCRIPT_MAX_LENGTH}
              value={speech.transcript}
              onChange={(e) => speech.setTranscript(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submit(speech.transcript)
                }
              }}
              placeholder="Ej. Anotar fío a Carlos López de 820, vence en 3 días"
              aria-label="Comando"
              className="mt-3 w-full resize-none rounded-2xl border-2 border-slate-200 bg-card px-4 py-3 text-[1.05rem] outline-none placeholder:text-slate-400 focus:border-primary/70"
            />
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <SecondaryButton onClick={() => void cancel()}>Cancelar</SecondaryButton>
              <PrimaryButton onClick={() => void submit(speech.transcript)} disabled={speech.transcript.trim().length < 2}>
                Procesar
              </PrimaryButton>
            </div>
            <TextLink onClick={() => void retryVoice()} icon={<Mic className="size-4" />}>
              Usar voz
            </TextLink>
          </>
        ) : view.kind === 'processing' ? (
          <div className="py-2 text-center" aria-live="polite" aria-busy="true">
            <span className="mx-auto flex size-20 items-center justify-center rounded-full bg-[#059669] text-white shadow-lg shadow-primary/30">
              <Sparkles className="size-9 animate-pulse" aria-hidden="true" />
            </span>
            <p className="mt-4 text-[1.1rem] font-semibold text-slate-900">Interpretando...</p>
            <p className="mt-1 line-clamp-2 text-[0.92rem] text-slate-500">«{speech.transcript.trim()}»</p>
            <Dots />
            <SecondaryButton className="mt-4 w-full" onClick={() => void cancel()}>
              Cancelar
            </SecondaryButton>
          </div>
        ) : view.kind === 'disambiguate' ? (
          <>
            <h2 className="text-[1.15rem] font-bold text-slate-900">
              {view.spokenName ? `¿A cuál ${view.spokenName.split(/\s+/)[0]} te refieres?` : '¿A qué cliente te refieres?'}
            </h2>
            <p className="text-[0.88rem] text-slate-500">Elige para {INTENT_QUESTION[view.intent]}</p>
            <ul className="mt-3 space-y-1.5">
              {view.candidates.map((c) => (
                <li key={c.id}>
                  <CandidateButton client={c} onPick={() => execute(stepForClient(view.intent, view.res, c, true), view.res)} />
                </li>
              ))}
              {view.intent === 'CREATE_FIO' && view.spokenName ? (
                <li>
                  <button
                    type="button"
                    onClick={() => execute(stepForNewClient(view.res, view.spokenName!), view.res)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[0.95rem] font-medium text-primary hover:bg-accent"
                  >
                    <UserPlus className="size-5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Es un cliente nuevo: «{view.spokenName}»</span>
                  </button>
                </li>
              ) : null}
            </ul>
            <SecondaryButton className="mt-3 w-full" onClick={() => void cancel()}>
              Cancelar
            </SecondaryButton>
          </>
        ) : view.kind === 'query' ? (
          <QueryCard
            client={view.client}
            onAccount={() => {
              onClose()
              navigate(`/clients/${view.client.id}`)
            }}
            onPay={() => {
              onClose()
              navigate(`/clients/${view.client.id}/pay`)
            }}
            onClose={onClose}
          />
        ) : view.kind === 'reminder' ? (
          <ReminderCard
            client={view.client}
            onClose={onClose}
            onAccount={() => { onClose(); navigate(`/clients/${view.client.id}`) }}
            onPrepare={() => { onClose(); navigate(`/reminders?clientId=${view.client.id}`) }}
          />
        ) : view.kind === 'payment-pick' ? (
          <>
            <h2 className="text-[1.1rem] font-bold text-slate-900">¿A quién le cobras?</h2>
            <p className="mt-1 text-[0.95rem] text-slate-600">
              {view.spokenName
                ? `No encontré a «${view.spokenName}» en tu libreta. Para registrar un pago, elige primero un cliente existente.`
                : 'No entendí a qué cliente cobrarle. Elígelo de la lista.'}
            </p>
            {view.prefill.amount ? (
              <p className="mt-2 text-[0.9rem] text-slate-500">
                Monto dictado: <Money amount={view.prefill.amount} currency={currency} className="font-semibold text-slate-800" />
              </p>
            ) : null}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <SecondaryButton onClick={() => void cancel()}>Cancelar</SecondaryButton>
              <PrimaryButton
                onClick={() => {
                  onClose()
                  openPayPicker(view.prefill)
                }}
              >
                Elegir cliente
              </PrimaryButton>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-[1.1rem] font-bold text-slate-900">No pude completar eso</h2>
            {speech.transcript.trim() ? (
              <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-[0.95rem] text-slate-700">«{speech.transcript.trim()}»</p>
            ) : null}
            <p className="mt-2 text-[0.95rem] text-slate-600" role="alert">
              {view.message}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <SecondaryButton onClick={() => void retryVoice()} icon={<RotateCcw className="size-4" />}>
                Reintentar voz
              </SecondaryButton>
              <PrimaryButton onClick={() => void editText()} icon={<Keyboard className="size-4" />}>
                Editar texto
              </PrimaryButton>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <SecondaryButton onClick={() => manual('fio')} icon={<Plus className="size-4" />}>
                Anotar fío manual
              </SecondaryButton>
              <SecondaryButton onClick={() => manual('pay')} icon={<CreditCard className="size-4" />}>
                Registrar pago manual
              </SecondaryButton>
            </div>
            <TextLink onClick={() => void cancel()}>Cerrar</TextLink>
          </>
        )}
      </section>
    </div>
  )
}

function useCurrency() {
  return useAuth().business?.currency ?? 'Bs.'
}

/** Círculo verde con micrófono y ondas sonoras animadas a ambos lados (ecuchando.jpg). */
function MicHero({ active }: { active: boolean }) {
  return (
    <div className="flex items-center justify-center gap-3" aria-hidden="true">
      <Waves side="left" active={active} />
      <span className="relative flex size-20 items-center justify-center rounded-full bg-[#059669] text-white shadow-lg shadow-primary/30">
        {active ? <span className="absolute inset-0 animate-ping rounded-full bg-[#059669]/30" /> : null}
        <Mic className="relative size-9" strokeWidth={2} />
      </span>
      <Waves side="right" active={active} />
    </div>
  )
}

function Waves({ side, active }: { side: 'left' | 'right'; active: boolean }) {
  // Tres arcos finos tipo "))))", del más cercano al micrófono al más lejano.
  const arcs = [
    { d: 'M 6 22 Q 13 32 6 42', delay: '0ms' },
    { d: 'M 15 13 Q 26 32 15 51', delay: '160ms' },
    { d: 'M 24 4 Q 39 32 24 60', delay: '320ms' },
  ]
  return (
    <svg width="40" height="64" viewBox="0 0 40 64" className={cn('text-[#059669]', side === 'left' && '-scale-x-100')}>
      {arcs.map((a) => (
        <path
          key={a.d}
          d={a.d}
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeLinecap="round"
          className={active ? 'animate-pulse' : 'opacity-30'}
          style={{ animationDelay: a.delay, animationDuration: '1.2s' }}
        />
      ))}
    </svg>
  )
}

function Dots() {
  return (
    <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
      {[0, 150, 300].map((d, i) => (
        <span
          key={d}
          className={cn('size-2.5 animate-bounce rounded-full', i === 2 ? 'bg-emerald-400' : 'bg-[#059669]')}
          style={{ animationDelay: `${d}ms`, animationDuration: '1s' }}
        />
      ))}
    </div>
  )
}

function PrimaryButton({ children, onClick, disabled, icon }: { children: ReactNode; onClick: () => void; disabled?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-primary px-3 text-[0.95rem] font-semibold text-primary-foreground shadow-sm shadow-primary/30 transition active:scale-[0.98] disabled:opacity-45"
    >
      {icon}
      {children}
    </button>
  )
}

function SecondaryButton({
  children,
  onClick,
  icon,
  className,
}: {
  children: ReactNode
  onClick: () => void
  icon?: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-muted px-3 text-[0.95rem] font-semibold text-slate-700 transition active:scale-[0.98]',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  )
}

function TextLink({ children, onClick, icon }: { children: ReactNode; onClick: () => void; icon?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="mx-auto mt-1.5 flex min-h-11 items-center gap-1.5 px-3 text-[0.9rem] font-medium text-slate-500 hover:text-slate-700">
      {icon}
      {children}
    </button>
  )
}

function CandidateButton({ client: c, onPick }: { client: VoiceMatchedClient; onPick: () => void }) {
  const currency = useCurrency()
  return (
    <button type="button" onClick={onPick} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left ring-1 ring-slate-200 hover:bg-muted active:bg-muted">
      <ClientAvatar name={c.name} seed={c.id} className="size-10 text-sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.95rem] font-semibold text-slate-900">{c.name}</span>
        <span className="money block truncate text-[0.8rem] text-slate-500">{formatPhone(c.phoneCountryCode, c.phoneNumber) ?? 'Sin teléfono'}</span>
      </span>
      <Money amount={c.balance} currency={currency} absolute className={cn('shrink-0 text-[0.95rem] font-bold', amountColor(c.status, c.balance))} />
    </button>
  )
}

function ClientHeader({ client: c }: { client: VoiceMatchedClient }) {
  const currency = useCurrency()
  const credit = c.balance.startsWith('-')
  return (
    <>
      <div className="flex items-center gap-3">
        <ClientAvatar name={c.name} seed={c.id} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[1.1rem] font-bold text-slate-900">{c.name}</h2>
          {c.phoneNumber ? (
            <p className="flex items-center gap-1.5 text-[0.85rem] text-slate-500">
              <Phone className="size-3.5" aria-hidden="true" />
              <span className="money">{formatPhone(c.phoneCountryCode, c.phoneNumber)}</span>
            </p>
          ) : null}
        </div>
        {credit ? (
          <span className="inline-flex h-6 items-center rounded-full bg-emerald-50 px-2.5 text-[0.8rem] font-medium text-emerald-700">Saldo a favor</span>
        ) : (
          <StatusBadge status={c.status} />
        )}
      </div>
      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-linear-to-br from-[#047857] to-[#10B981] px-4 py-3 text-white">
        <Wallet className="size-7 shrink-0 opacity-90" strokeWidth={1.5} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[0.85rem] opacity-90">{credit ? 'Saldo a favor' : 'Saldo actual'}</p>
          <Money amount={c.balance} currency={currency} absolute showCode className="block text-[1.6rem] leading-tight font-bold" codeClassName="opacity-90" />
        </div>
      </div>
      {c.oldestDueDate && !credit ? (
        <p className="mt-2 text-[0.85rem] text-slate-500">
          {c.status === 'OVERDUE' ? 'Venció' : 'Vence'} el {formatIsoDate(c.oldestDueDate)}
        </p>
      ) : null}
    </>
  )
}

function QueryCard({ client, onAccount, onPay, onClose }: { client: VoiceMatchedClient; onAccount: () => void; onPay: () => void; onClose: () => void }) {
  return (
    <>
      <ClientHeader client={client} />
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <SecondaryButton onClick={onAccount}>Ver cuenta</SecondaryButton>
        <PrimaryButton onClick={onPay} icon={<CreditCard className="size-4" />}>
          Registrar pago
        </PrimaryButton>
      </div>
      <TextLink onClick={onClose}>Cerrar</TextLink>
    </>
  )
}

function ReminderCard({
  client: c,
  onClose,
  onAccount,
  onPrepare,
}: {
  client: VoiceMatchedClient
  onClose: () => void
  onAccount: () => void
  onPrepare: () => void
}) {
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const owes = /^\d/.test(c.balance) && /[1-9]/.test(c.balance)
  const [today] = useState(() => localIsoDate(new Date(), business?.timezone ?? 'America/La_Paz'))
  const url = owes
    ? whatsappUrl(
        c.phoneCountryCode,
        c.phoneNumber,
        buildReminderText({
          clientName: c.name,
          balance: c.balance,
          currency,
          businessName: business?.name ?? 'nuestro negocio',
          oldestDueDate: c.oldestDueDate,
          today,
        }),
      )
    : null
  return (
    <>
      <ClientHeader client={c} />
      {!owes ? (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-[0.92rem] text-emerald-800">Este cliente no tiene deuda pendiente: no hace falta recordarle.</p>
      ) : !url ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[0.92rem] text-amber-800" role="alert">
          {c.name} no tiene teléfono registrado. Agrégalo desde su cuenta para enviarle recordatorios.
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <SecondaryButton onClick={onAccount}>Ver cuenta</SecondaryButton>
        <button
          type="button"
          onClick={onPrepare}
          className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-[#F59E0B] px-3 text-[0.95rem] font-semibold text-white shadow-sm active:scale-[0.98]"
        >
          <WhatsAppIcon className="size-5" strokeWidth={2} /> Recordatorio
        </button>
      </div>
      {/* Acceso rápido: abre WhatsApp directo con la plantilla por defecto del tono recomendado. */}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className="mt-1 flex min-h-11 items-center justify-center gap-1.5 text-[0.92rem] font-semibold text-primary"
        >
          Enviar ya por WhatsApp
        </a>
      ) : null}
      <TextLink onClick={onClose}>Cerrar</TextLink>
    </>
  )
}


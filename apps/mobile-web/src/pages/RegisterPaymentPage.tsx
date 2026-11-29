import { useState, type FormEvent, type ReactNode } from 'react'
import { Banknote, Check, CircleEllipsis, Coins, Info, Loader2, Phone, QrCode, ReceiptText, TriangleAlert, Wallet } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  CreatePaymentSchema,
  OVERPAYMENT_CONFIRMATION_REQUIRED,
  PaymentMethod,
  compareAmounts,
  formatMoney,
  formatMoneyParts,
  halfAmount,
  sanitizeAmountInput,
  subtractAmounts,
  type PaymentResponse,
} from '@fio/shared'
import { ClientAvatar } from '@/components/clients/ClientAvatar'
import { Money } from '@/components/clients/Money'
import { StatusBadge } from '@/components/clients/StatusBadge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailLayout } from '@/components/layout/DetailLayout'
import { AiFilledBadge } from '@/components/ledger/AiFilledBadge'
import { useAuth } from '@/auth/auth-context'
import { useClientStatement } from '@/hooks/use-client-statement'
import { api, ApiError } from '@/lib/api-client'
import { newIdempotencyKey } from '@/lib/ids'
import { emitLedgerChanged } from '@/lib/ledger-events'
import { cn } from '@/lib/utils'
import { formatPhone } from '@/lib/whatsapp'


/**
 * Precarga opcional vía `navigate('/clients/:id/pay', { state: { prefill } })`
 * (p. ej. el asistente de voz en la Etapa 4). Los campos en `aiFields` muestran
 * "Completado por IA" hasta que el usuario los edita.
 */
export interface PaymentPrefill {
  amount?: string
  method?: PaymentMethod
  voiceTranscript?: string
  aiFields?: Array<'amount' | 'method'>
}

const AMOUNT_RE = /^\d{1,10}(\.\d{1,2})?$/
const isValidAmount = (a: string) => AMOUNT_RE.test(a) && /[1-9]/.test(a)

/** Registrar abono (RF-04.3 / RF-04.4). Desde el detalle: 3 toques con "Liquidar todo". */
export function RegisterPaymentPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const { data, error, reload } = useClientStatement(id)
  const prefill = (useLocation().state as { prefill?: PaymentPrefill } | null)?.prefill
  const [amount, setAmount] = useState(prefill?.amount ?? '')
  const [method, setMethodState] = useState<PaymentMethod>(prefill?.method ?? PaymentMethod.CASH)
  const [aiFields, setAiFields] = useState<ReadonlySet<'amount' | 'method'>>(() => new Set(prefill?.aiFields ?? []))
  const humanEdited = (f: 'amount' | 'method') =>
    setAiFields((s) => {
      if (!s.has(f)) return s
      const next = new Set(s)
      next.delete(f)
      return next
    })
  const setMethod = (m: PaymentMethod) => {
    humanEdited('method')
    setMethodState(m)
  }
  const [confirmCredit, setConfirmCredit] = useState(false)
  const [saving, setSaving] = useState(false)
  // Una clave por sesión del formulario: reintentos/doble toque no duplican el abono.
  const [idempotencyKey] = useState(newIdempotencyKey)
  const back = () => navigate(`/clients/${id}`, { replace: true })

  if (error || !data) {
    return (
      <DetailLayout title="Registrar Pago" onBack={back}>
        {error ? (
          <p className="mx-5 rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>
        ) : (
          <div className="space-y-4 px-5" aria-busy="true">
            <Skeleton className="h-24 rounded-3xl" />
            <Skeleton className="h-40 rounded-3xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
        )}
      </DetailLayout>
    )
  }

  const { client } = data
  const balance = client.balance
  const owes = compareAmounts(balance, '0') > 0
  const valid = isValidAmount(amount)
  const overpay = valid && compareAmounts(amount, balance) > 0
  const newBalance = valid ? subtractAmounts(balance, amount) : balance
  const excess = valid ? subtractAmounts(amount, owes ? balance : '0') : '0'
  const symbol = formatMoneyParts('0', currency)

  const setAmountValue = (v: string) => {
    humanEdited('amount')
    setAmount(v)
    setConfirmCredit(false)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving || !valid || (overpay && !confirmCredit)) return
    const parsed = CreatePaymentSchema.safeParse({
      clientId: client.id,
      amount,
      method,
      allowCreditBalance: overpay && confirmCredit,
      idempotencyKey,
      origin: prefill?.aiFields?.length ? 'AI_VOICE' : 'MANUAL',
      voiceTranscript: prefill?.aiFields?.length ? prefill.voiceTranscript : undefined,
    })
    if (!parsed.success) return
    setSaving(true)
    try {
      const res = await api.post<PaymentResponse>('/payments', parsed.data)
      toast.success(`Abono de ${formatMoney(res.payment.amount, currency)} registrado`)
      emitLedgerChanged()
      back()
    } catch (err) {
      if (err instanceof ApiError && err.code === OVERPAYMENT_CONFIRMATION_REQUIRED) {
        // El saldo cambió mientras tanto: recargar y pedir confirmación de nuevo.
        toast.warning(err.message)
        await reload()
      } else {
        toast.error(err instanceof ApiError ? err.message : 'No se pudo registrar. Intenta de nuevo.')
      }
      setSaving(false)
    }
  }

  return (
    <DetailLayout title="Registrar Pago" onBack={back}>
      <form noValidate onSubmit={onSubmit} className="px-4 pb-6">
        <section className="flex items-center gap-4">
          <ClientAvatar name={client.name} seed={client.id} className="size-[4.5rem] text-2xl" />
          <div className="min-w-0">
            <h2 className="truncate text-[1.4rem] font-bold text-slate-900">{client.name}</h2>
            {client.phoneNumber ? (
              <p className="mt-0.5 flex items-center gap-1.5 text-slate-600">
                <Phone className="size-4" aria-hidden="true" />
                <span className="money">{formatPhone(client.phoneCountryCode, client.phoneNumber)}</span>
              </p>
            ) : null}
            <div className="mt-1.5">
              {balance.startsWith('-') ? (
                <span className="inline-flex h-6 items-center rounded-full bg-emerald-50 px-2.5 text-[0.8rem] font-medium text-emerald-700">Saldo a favor</span>
              ) : (
                <StatusBadge status={client.status} />
              )}
            </div>
          </div>
        </section>

        <section className="mt-5 rounded-3xl bg-linear-to-br from-[#047857] via-[#059669] to-[#10B981] px-5 py-5 text-white shadow-lg shadow-primary/25">
          <div className="flex items-start gap-4">
            <Wallet className="mt-1 size-9 shrink-0 opacity-90" strokeWidth={1.5} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-[1.05rem] opacity-95">{balance.startsWith('-') ? 'Saldo a favor' : 'Saldo pendiente'}</p>
              <Money amount={balance} currency={currency} absolute showCode className="block text-[2.2rem] leading-tight font-bold" codeClassName="opacity-90" />
            </div>
            <Popover>
              <PopoverTrigger type="button" aria-label="¿Qué es el saldo pendiente?" className="-m-2 flex size-11 items-center justify-center rounded-full">
                <Info className="size-6 opacity-90" />
              </PopoverTrigger>
              <PopoverContent align="end">
                El abono se aplica primero a los fíos más antiguos (por fecha de vencimiento).
              </PopoverContent>
            </Popover>
          </div>
          <p className="mt-3 text-center text-[0.92rem] opacity-90">
            {balance.startsWith('-') ? 'El cliente tiene crédito a su favor.' : 'Este es el monto que aún debe el cliente.'}
          </p>
        </section>

        <section className="mt-6">
          <label htmlFor="pay-amount" className="mb-2 block text-[1.1rem] font-bold text-slate-900">
            Monto a abonar
            <AiFilledBadge show={aiFields.has('amount')} />
          </label>
          <div className="flex h-20 items-center gap-3 rounded-2xl border-2 border-emerald-200 bg-card px-5 focus-within:border-primary/70">
            <span className="money text-2xl font-medium text-slate-500">{symbol.symbol}</span>
            <input
              id="pay-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmountValue(sanitizeAmountInput(e.target.value))}
              className="money h-full min-w-0 flex-1 bg-transparent text-[2.5rem] font-bold text-slate-900 outline-none placeholder:text-slate-300"
            />
            {symbol.code ? <span className="text-lg font-medium text-slate-500">{symbol.code}</span> : null}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <QuickAmount
              icon={<span className="block size-6 rounded-full border-2 border-slate-900 bg-[linear-gradient(90deg,#0f172a_50%,transparent_50%)]" />}
              label="Abonar mitad"
              amount={owes ? halfAmount(balance) : null}
              currency={currency}
              onPick={setAmountValue}
            />
            <QuickAmount
              icon={<Coins className="size-6" strokeWidth={1.75} />}
              label="Liquidar todo"
              amount={owes ? balance : null}
              currency={currency}
              onPick={setAmountValue}
            />
          </div>
        </section>

        <section className="mt-6">
          <h3 className="mb-2 text-[1.1rem] font-bold text-slate-900">
            Método de pago
            <AiFilledBadge show={aiFields.has('method')} />
          </h3>
          <div role="radiogroup" aria-label="Método de pago" className="grid grid-cols-2 gap-3">
            <MethodCard value={PaymentMethod.CASH} current={method} onPick={setMethod} label="Efectivo" icon={<Banknote className="size-9" strokeWidth={1.5} />} />
            <MethodCard value={PaymentMethod.TRANSFER_QR} current={method} onPick={setMethod} label="Transferencia / QR" icon={<QrCode className="size-9" strokeWidth={1.5} />} />
          </div>
          <button
            type="button"
            role="radio"
            aria-checked={method === PaymentMethod.OTHER}
            onClick={() => setMethod(PaymentMethod.OTHER)}
            className={cn(
              'mt-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-[0.92rem]',
              method === PaymentMethod.OTHER ? 'font-semibold text-primary' : 'text-slate-500',
            )}
          >
            <CircleEllipsis className="size-4" aria-hidden="true" /> Otro método {method === PaymentMethod.OTHER ? '✓' : ''}
          </button>
        </section>

        {valid ? (
          overpay ? (
            <section className="mt-4 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200" aria-live="polite">
              <div className="flex gap-3">
                <TriangleAlert className="mt-0.5 size-6 shrink-0 text-amber-600" aria-hidden="true" />
                <div className="min-w-0 text-[0.95rem] text-amber-900">
                  <p>
                    El abono supera la deuda por{' '}
                    <Money amount={excess} currency={currency} showCode className="font-bold" />.
                  </p>
                  <p className="mt-0.5">
                    Quedará un saldo a favor de <Money amount={newBalance} currency={currency} absolute showCode className="font-semibold" />.
                  </p>
                </div>
              </div>
              <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white/70 px-3">
                <input
                  type="checkbox"
                  checked={confirmCredit}
                  onChange={(e) => setConfirmCredit(e.target.checked)}
                  className="size-5 accent-amber-600"
                />
                <span className="font-semibold text-amber-900">Confirmar como saldo a favor</span>
              </label>
            </section>
          ) : (
            <section className="mt-4 flex gap-3 rounded-2xl bg-muted p-4" aria-live="polite">
              <ReceiptText className="mt-0.5 size-7 shrink-0 text-slate-700" strokeWidth={1.5} aria-hidden="true" />
              <div className="min-w-0 text-[0.95rem] text-slate-700">
                <p>
                  Se registrará un abono por{' '}
                  <Money amount={amount} currency={currency} showCode className="text-[1.05rem] font-bold text-emerald-600" />
                </p>
                <p className="mt-0.5">
                  El nuevo saldo será de <Money amount={newBalance} currency={currency} showCode />.
                </p>
              </div>
            </section>
          )
        ) : null}

        <button
          type="submit"
          disabled={saving || !valid || (overpay && !confirmCredit)}
          aria-busy={saving}
          className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-md shadow-primary/25 transition active:scale-[0.99] disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
          {saving ? 'Registrando…' : 'Confirmar Pago'}
        </button>
      </form>
    </DetailLayout>
  )
}

function QuickAmount({
  icon,
  label,
  amount,
  currency,
  onPick,
}: {
  icon: ReactNode
  label: string
  amount: string | null
  currency: string
  onPick: (a: string) => void
}) {
  return (
    <button
      type="button"
      disabled={amount === null}
      onClick={() => amount && onPick(amount)}
      className="flex min-h-[4.25rem] items-center gap-3 rounded-2xl bg-card px-3.5 text-left shadow-sm ring-1 ring-slate-200/70 transition active:scale-[0.98] disabled:opacity-50"
    >
      <span className="shrink-0 text-slate-900" aria-hidden="true">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[0.98rem] font-semibold text-slate-900">{label}</span>
        <span className="block truncate text-sm text-slate-500">
          {amount ? <Money amount={amount} currency={currency} /> : 'Sin deuda'}
        </span>
      </span>
    </button>
  )
}

function MethodCard({
  value,
  current,
  onPick,
  label,
  icon,
}: {
  value: PaymentMethod
  current: PaymentMethod
  onPick: (m: PaymentMethod) => void
  label: string
  icon: ReactNode
}) {
  const active = value === current
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onPick(value)}
      className={cn(
        'relative flex h-28 flex-col items-center justify-center gap-2 rounded-2xl border-2 px-2 transition active:scale-[0.98]',
        active ? 'border-primary bg-accent' : 'border-transparent bg-card shadow-sm ring-1 ring-slate-200/70',
      )}
    >
      <span className={cn('absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full', active ? 'bg-primary text-white' : 'border-2 border-slate-300')}>
        {active ? <Check className="size-4" strokeWidth={3} /> : null}
      </span>
      <span className={active ? 'text-primary' : 'text-slate-900'} aria-hidden="true">{icon}</span>
      <span className="text-center text-[0.95rem] font-semibold text-slate-900">{label}</span>
    </button>
  )
}

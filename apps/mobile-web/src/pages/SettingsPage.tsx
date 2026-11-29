import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CreditCard, Loader2, LogOut, Store, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  DEFAULT_PHONE_COUNTRY_CODE,
  UpdateBusinessSchema,
  type BusinessProfile,
  type Currency,
  type UpdateBusinessInput,
} from '@fio/shared'
import { CurrencyPills, IconInput, PhoneField, TermPills } from '@/components/forms/fields'
import { LogoPicker } from '@/components/forms/LogoPicker'
import { AlertPreferencesCard } from '@/components/settings/AlertPreferencesCard'
import { PageHeader } from '@/components/layout/PageHeader'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { zodFieldErrors, type FieldErrors } from '@/lib/form-errors'
import { formatMoney, sanitizeAmountInput } from '@fio/shared'

interface FormState {
  logoBase64: string | null
  businessName: string
  ownerName: string
  phoneCountryCode: string
  phoneNumber: string
  currency: Currency
  defaultTermDays: number
  /** '' = sin límite */
  defaultCreditLimit: string
}

type Field = keyof FormState

function toForm(b: BusinessProfile): FormState {
  return {
    logoBase64: b.logoUrl,
    businessName: b.name,
    ownerName: b.ownerName ?? '',
    phoneCountryCode: b.phoneCountryCode ?? DEFAULT_PHONE_COUNTRY_CODE,
    phoneNumber: b.phoneNumber ?? '',
    currency: b.currency,
    defaultTermDays: b.defaultTermDays,
    defaultCreditLimit: b.defaultCreditLimit ?? '',
  }
}

/** Sólo los campos modificados (PATCH parcial); el teléfono viaja en pareja. */
function diff(initial: FormState, f: FormState): UpdateBusinessInput {
  const out: UpdateBusinessInput = {}
  if (f.businessName !== initial.businessName) out.businessName = f.businessName
  if (f.ownerName !== initial.ownerName) out.ownerName = f.ownerName
  if (f.phoneCountryCode !== initial.phoneCountryCode || f.phoneNumber !== initial.phoneNumber) {
    out.phoneCountryCode = f.phoneCountryCode
    out.phoneNumber = f.phoneNumber
  }
  if (f.currency !== initial.currency) out.currency = f.currency
  if (f.defaultTermDays !== initial.defaultTermDays) out.defaultTermDays = f.defaultTermDays
  if (f.logoBase64 !== initial.logoBase64) out.logoBase64 = f.logoBase64
  if (f.defaultCreditLimit !== initial.defaultCreditLimit) {
    out.defaultCreditLimit = f.defaultCreditLimit === '' ? null : f.defaultCreditLimit
  }
  return out
}

export function SettingsPage() {
  const { business, setBusiness, logout } = useAuth()
  const navigate = useNavigate()
  const [initial, setInitial] = useState<FormState | null>(business ? toForm(business) : null)
  const [form, setForm] = useState<FormState | null>(initial)
  const [errors, setErrors] = useState<FieldErrors<Field>>({})
  const [saving, setSaving] = useState(false)

  // Siempre releer del servidor (fuente de verdad, CA-03 "se refleja tras recargar").
  useEffect(() => {
    let cancelled = false
    api
      .get<BusinessProfile>('/business')
      .then((b) => {
        if (cancelled) return
        setBusiness(b)
        const f = toForm(b)
        setInitial(f)
        setForm(f)
      })
      .catch((e) => {
        if (!cancelled && !(e instanceof ApiError && e.status === 403)) toast.error('No se pudo cargar tu negocio.')
      })
    return () => {
      cancelled = true
    }
  }, [setBusiness])

  const changes = useMemo(() => (initial && form ? diff(initial, form) : {}), [initial, form])
  const dirty = Object.keys(changes).length > 0

  const set = <K extends Field>(key: K, value: FormState[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f))
    setErrors((e) => ({ ...e, [key]: undefined, ...(key === 'phoneCountryCode' ? { phoneNumber: undefined } : {}) }))
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!dirty || saving) return
    const parsed = UpdateBusinessSchema.safeParse(changes)
    if (!parsed.success) {
      setErrors(zodFieldErrors<Field>(parsed.error))
      return
    }
    setSaving(true)
    try {
      const updated = await api.patch<BusinessProfile>('/business', parsed.data)
      setBusiness(updated)
      const f = toForm(updated)
      setInitial(f)
      setForm(f)
      toast.success('Cambios guardados')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No se pudo guardar. Intenta de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  async function onLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <>
      <PageHeader title="Ajustes" subtitle="Perfil y políticas de tu negocio" />
      {!form ? (
        <div className="space-y-4 px-5" aria-busy="true">
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-40 rounded-3xl" />
        </div>
      ) : (
        <form noValidate onSubmit={onSubmit} className="space-y-4 px-4">
          <section className="space-y-5 rounded-3xl bg-card px-4 pt-6 pb-5 shadow-sm ring-1 ring-slate-200/70">
            <LogoPicker value={form.logoBase64} onChange={(v) => set('logoBase64', v)} label="Logo" />
            {errors.logoBase64 ? <p className="text-center text-sm text-destructive">{errors.logoBase64}</p> : null}
            <IconInput
              label="Nombre del comercio"
              icon={Store}
              placeholder="Ej. Abarrotes Don Pepe"
              maxLength={80}
              value={form.businessName}
              onChange={(e) => set('businessName', e.target.value)}
              error={errors.businessName}
            />
            <IconInput
              label="Nombre del dueño / encargado"
              icon={UserRound}
              placeholder="Ej. Carlos López"
              maxLength={80}
              value={form.ownerName}
              onChange={(e) => set('ownerName', e.target.value)}
              error={errors.ownerName}
            />
            <PhoneField
              countryCode={form.phoneCountryCode}
              number={form.phoneNumber}
              onCountryCodeChange={(v) => set('phoneCountryCode', v)}
              onNumberChange={(v) => set('phoneNumber', v)}
              error={errors.phoneNumber ?? errors.phoneCountryCode}
            />
          </section>

          <section className="space-y-5 rounded-3xl bg-card px-4 pt-5 pb-5 shadow-sm ring-1 ring-slate-200/70">
            <h2 className="text-base font-semibold text-slate-900">Política de crédito</h2>
            <CurrencyPills value={form.currency} onChange={(v) => set('currency', v)} />
            <IconInput
              label="Límite de crédito sugerido por cliente"
              icon={CreditCard}
              inputMode="decimal"
              placeholder="Sin límite"
              className="[&_input]:money"
              adornment={<span className="money shrink-0 text-base font-medium text-slate-500">{form.currency}</span>}
              value={form.defaultCreditLimit}
              onChange={(e) => set('defaultCreditLimit', sanitizeAmountInput(e.target.value))}
              error={errors.defaultCreditLimit}
              hint={
                form.defaultCreditLimit && /[1-9]/.test(form.defaultCreditLimit) ? (
                  <>
                    Cada cliente nuevo podrá deber hasta{' '}
                    <span className="money font-medium text-slate-700">{formatMoney(form.defaultCreditLimit, form.currency)}</span>
                  </>
                ) : (
                  'Déjalo vacío para no limitar el crédito.'
                )
              }
            />
            <TermPills value={form.defaultTermDays} onChange={(v) => set('defaultTermDays', v)} />
          </section>

          {business ? <AlertPreferencesCard key={business.updatedAt} business={business} /> : null}

          <button
            type="submit"
            disabled={!dirty || saving}
            aria-busy={saving}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-md shadow-primary/25 transition hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.99] disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-destructive/10 text-base font-semibold text-destructive transition hover:bg-destructive/15 focus-visible:ring-3 focus-visible:ring-destructive/30 focus-visible:outline-none"
          >
            <LogOut className="size-5" aria-hidden="true" />
            Cerrar sesión
          </button>
          <div className="h-2" />
        </form>
      )}
    </>
  )
}

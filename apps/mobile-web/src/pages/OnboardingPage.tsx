import { useState, type FormEvent } from 'react'
import { ChevronLeft, Loader2, Store, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  CompleteOnboardingSchema,
  DEFAULT_CURRENCY,
  DEFAULT_PHONE_COUNTRY_CODE,
  DEFAULT_TERM_DAYS,
  type AuthSessionResponse,
  type CompleteOnboardingInput,
  type Currency,
} from '@fio/shared'
import { CurrencyPills, IconInput, PhoneField, TermPills } from '@/components/forms/fields'
import { LogoPicker } from '@/components/forms/LogoPicker'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { zodFieldErrors, type FieldErrors } from '@/lib/form-errors'

type Field = 'businessName' | 'ownerName' | 'phoneNumber' | 'phoneCountryCode' | 'logoBase64'

export function OnboardingPage() {
  const { user, applySession, logout } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    businessName: '',
    ownerName: user?.name ?? '',
    phoneCountryCode: DEFAULT_PHONE_COUNTRY_CODE,
    phoneNumber: '',
    currency: DEFAULT_CURRENCY as Currency,
    defaultTermDays: DEFAULT_TERM_DAYS,
    logoBase64: null as string | null,
  })
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Validación en vivo con el MISMO schema que usa la API; el error de un campo
  // se muestra al salir de él (blur) o tras intentar enviar.
  const allErrors = validate(form)
  const errors: FieldErrors<Field> = Object.fromEntries(
    Object.entries(allErrors).filter(([k]) => submitted || touched[k as Field]),
  )
  const touch = (f: Field) => () => setTouched((t) => ({ ...t, [f]: true }))

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
  }

  const requiredFilled = form.businessName.trim() !== '' && form.ownerName.trim() !== '' && form.phoneNumber.trim() !== ''

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setSubmitted(true)
    const parsed = CompleteOnboardingSchema.safeParse(form satisfies CompleteOnboardingInput)
    if (!parsed.success) return // errores visibles junto a cada campo; no se llama a la API (CA-02)
    setSubmitting(true)
    try {
      const session = await api.post<AuthSessionResponse>('/business/onboarding', parsed.data)
      applySession(session)
      toast.success('¡Listo! Tu negocio está registrado.')
      navigate('/', { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Ya existía (doble envío / otra pestaña): refrescar sesión y entrar.
        toast.info('Tu negocio ya estaba registrado.')
        window.location.replace('/')
        return
      }
      toast.error(err instanceof ApiError ? err.message : 'No se pudo guardar. Intenta de nuevo.')
      setSubmitting(false)
    }
  }

  async function onBack() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="mx-auto w-full max-w-md px-4 pt-safe pb-safe">
      <div className="pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Volver e iniciar con otra cuenta"
          className="-ml-2 flex size-11 items-center justify-center rounded-full text-primary hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <ChevronLeft className="size-7" strokeWidth={2} />
        </button>
      </div>

      <header className="px-1 pt-3 pb-5 text-center">
        <h1 className="text-[1.55rem] leading-tight font-bold tracking-tight text-slate-900 min-[400px]:text-[1.7rem] min-[425px]:text-[1.85rem]">
          Tu negocio en 20 segundos
        </h1>
        <p className="mt-1.5 text-[1.02rem] text-slate-500">Completa lo básico para empezar a cobrar</p>
      </header>

      <form
        noValidate
        onSubmit={onSubmit}
        className="mb-6 space-y-5 rounded-3xl bg-card px-4 pt-6 pb-5 shadow-sm ring-1 ring-slate-200/70 min-[400px]:px-5"
      >
        <LogoPicker value={form.logoBase64} onChange={(v) => set('logoBase64', v)} />

        <IconInput
          label="Nombre del negocio"
          icon={Store}
          placeholder="Ej. Abarrotes Don Pepe"
          autoComplete="organization"
          maxLength={80}
          value={form.businessName}
          onChange={(e) => set('businessName', e.target.value)}
          onBlur={touch('businessName')}
          error={errors.businessName}
        />
        <IconInput
          label="Nombre del dueño / encargado"
          icon={UserRound}
          placeholder="Ej. Carlos López"
          autoComplete="name"
          maxLength={80}
          value={form.ownerName}
          onChange={(e) => set('ownerName', e.target.value)}
          onBlur={touch('ownerName')}
          error={errors.ownerName}
        />
        <PhoneField
          countryCode={form.phoneCountryCode}
          number={form.phoneNumber}
          onCountryCodeChange={(v) => set('phoneCountryCode', v)}
          onNumberChange={(v) => set('phoneNumber', v)}
          onBlur={touch('phoneNumber')}
          error={errors.phoneNumber ?? errors.phoneCountryCode}
        />
        <CurrencyPills value={form.currency} onChange={(v) => set('currency', v)} />
        <TermPills value={form.defaultTermDays} onChange={(v) => set('defaultTermDays', v)} />

        <button
          type="submit"
          disabled={submitting || !requiredFilled}
          aria-busy={submitting}
          className="mt-2 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-md shadow-primary/25 transition hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.99] disabled:opacity-50"
        >
          {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
          {submitting ? 'Guardando…' : 'Empezar a usar la app'}
        </button>
      </form>
    </main>
  )
}

function validate(form: CompleteOnboardingInput): FieldErrors<Field> {
  const r = CompleteOnboardingSchema.safeParse(form)
  return r.success ? {} : zodFieldErrors<Field>(r.error)
}

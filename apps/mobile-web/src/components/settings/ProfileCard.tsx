import { useState, type FormEvent } from 'react'
import { CircleDollarSign, Globe, Loader2, Pencil, Phone, Store, UserRound } from 'lucide-react'
import {
  BUSINESS_TIMEZONES,
  DEFAULT_PHONE_COUNTRY_CODE,
  UpdateBusinessSchema,
  type BusinessProfile,
  type Currency,
  type UpdateBusinessInput,
} from '@fio/shared'
import { CurrencyPills, IconInput, PhoneField } from '@/components/forms/fields'
import { LogoPicker } from '@/components/forms/LogoPicker'
import { BottomSheet, BottomSheetBody, BottomSheetFooter } from '@/components/ledger/BottomSheet'
import { zodFieldErrors, type FieldErrors } from '@/lib/form-errors'
import { initials } from '@/lib/client-display'
import { formatPhone } from '@/lib/whatsapp'
import { useBusinessPatch } from './use-business-patch'

/** Tarjeta 1 de ajustes.jpg: "Perfil del Negocio" + botón Editar. */
export function ProfileCard({ business }: { business: BusinessProfile }) {
  const [open, setOpen] = useState(false)
  const phone = formatPhone(business.phoneCountryCode, business.phoneNumber)
  const tz = BUSINESS_TIMEZONES.find((t) => t.value === business.timezone)?.label ?? business.timezone
  return (
    <section aria-labelledby="profile-title" className="flex items-start gap-3.5 rounded-3xl bg-card p-4 shadow-sm ring-1 ring-slate-200/70">
      {business.logoUrl ? (
        <img src={business.logoUrl} alt="" className="size-[4.5rem] shrink-0 rounded-full object-cover shadow-sm ring-2 ring-white" />
      ) : (
        <span aria-hidden="true" className="flex size-[4.5rem] shrink-0 items-center justify-center rounded-full bg-accent text-2xl font-bold text-primary">
          {initials(business.name)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h2 id="profile-title" className="min-w-0 flex-1 pt-1 text-[1.02rem] leading-tight font-semibold text-slate-900">
            Perfil del Negocio
          </h2>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="-mt-0.5 -mr-1 flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-[0.92rem] font-semibold text-primary active:scale-[0.98]"
          >
            <Pencil className="size-4" aria-hidden="true" /> Editar
          </button>
        </div>
        <p className="truncate text-[0.97rem] font-medium text-slate-800">{business.name}</p>
        <p className="mt-1 flex items-center gap-2 text-[0.9rem] text-slate-600">
          <Phone className="size-4 shrink-0" aria-hidden="true" />
          <span className="money truncate">{phone ?? 'Sin teléfono'}</span>
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-[0.9rem] text-slate-600">
          <CircleDollarSign className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {business.currency} · {tz}
          </span>
        </p>
      </div>
      <ProfileEditSheet open={open} onOpenChange={setOpen} business={business} />
    </section>
  )
}

interface FormState {
  logoBase64: string | null
  businessName: string
  ownerName: string
  phoneCountryCode: string
  phoneNumber: string
  currency: Currency
  timezone: string
}
type Field = keyof FormState

const toForm = (b: BusinessProfile): FormState => ({
  logoBase64: b.logoUrl,
  businessName: b.name,
  ownerName: b.ownerName ?? '',
  phoneCountryCode: b.phoneCountryCode ?? DEFAULT_PHONE_COUNTRY_CODE,
  phoneNumber: b.phoneNumber ?? '',
  currency: b.currency,
  timezone: b.timezone,
})

function diff(a: FormState, f: FormState): UpdateBusinessInput {
  const out: UpdateBusinessInput = {}
  if (f.businessName !== a.businessName) out.businessName = f.businessName
  if (f.ownerName !== a.ownerName) out.ownerName = f.ownerName
  if (f.phoneCountryCode !== a.phoneCountryCode || f.phoneNumber !== a.phoneNumber) {
    out.phoneCountryCode = f.phoneCountryCode
    out.phoneNumber = f.phoneNumber
  }
  if (f.currency !== a.currency) out.currency = f.currency
  if (f.timezone !== a.timezone) out.timezone = f.timezone
  if (f.logoBase64 !== a.logoBase64) out.logoBase64 = f.logoBase64
  return out
}

function ProfileEditSheet({ open, onOpenChange, business }: { open: boolean; onOpenChange: (o: boolean) => void; business: BusinessProfile }) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Editar perfil" description="Así te verán tus clientes en los recordatorios">
      <ProfileForm business={business} onDone={() => onOpenChange(false)} />
    </BottomSheet>
  )
}

/** Vive dentro del sheet (se desmonta al cerrar): cada apertura parte del perfil actual. */
function ProfileForm({ business, onDone }: { business: BusinessProfile; onDone: () => void }) {
  const [initial] = useState(() => toForm(business))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<FieldErrors<Field>>({})
  const { save, saving } = useBusinessPatch()
  const changes = diff(initial, form)
  const dirty = Object.keys(changes).length > 0
  const tzOptions = BUSINESS_TIMEZONES.some((t) => t.value === form.timezone)
    ? BUSINESS_TIMEZONES
    : [...BUSINESS_TIMEZONES, { value: form.timezone, label: form.timezone }]

  const set = <K extends Field>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => ({ ...e, [k]: undefined, ...(k === 'phoneCountryCode' ? { phoneNumber: undefined } : {}) }))
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!dirty || saving) return
    const parsed = UpdateBusinessSchema.safeParse(changes)
    if (!parsed.success) {
      setErrors(zodFieldErrors<Field>(parsed.error))
      return
    }
    if (await save(changes, 'Perfil actualizado')) onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <BottomSheetBody>
        <div className="space-y-5 pt-1">
          <LogoPicker value={form.logoBase64} onChange={(v) => set('logoBase64', v)} label="Logo" />
          {errors.logoBase64 ? <p className="text-center text-sm text-destructive">{errors.logoBase64}</p> : null}
          <IconInput label="Nombre del comercio" icon={Store} maxLength={80} value={form.businessName} onChange={(e) => set('businessName', e.target.value)} error={errors.businessName} />
          <IconInput label="Nombre del dueño / encargado" icon={UserRound} maxLength={80} value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} error={errors.ownerName} />
          <PhoneField
            countryCode={form.phoneCountryCode}
            number={form.phoneNumber}
            onCountryCodeChange={(v) => set('phoneCountryCode', v)}
            onNumberChange={(v) => set('phoneNumber', v)}
            error={errors.phoneNumber ?? errors.phoneCountryCode}
          />
          <CurrencyPills value={form.currency} onChange={(v) => set('currency', v)} />
          <div>
            <label htmlFor="business-tz" className="mb-2 block text-[0.95rem] font-medium text-foreground">
              Zona horaria
            </label>
            <div className="flex h-14 items-center gap-3 rounded-2xl bg-muted px-4 focus-within:ring-2 focus-within:ring-primary/60">
              <Globe className="size-5 shrink-0 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
              <select
                id="business-tz"
                value={form.timezone}
                onChange={(e) => set('timezone', e.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
              >
                {tzOptions.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1.5 px-1 text-xs text-muted-foreground">Define qué es "hoy" para vencimientos, alertas y reportes.</p>
          </div>
        </div>
      </BottomSheetBody>
      <BottomSheetFooter>
        <button
          type="submit"
          disabled={!dirty || saving}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
          {saving ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </BottomSheetFooter>
    </form>
  )
}

import { useState, type FormEvent } from 'react'
import { CreditCard, Loader2, NotebookPen, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import {
  CLIENT_NOTES_MAX,
  CreateClientSchema,
  DEFAULT_PHONE_COUNTRY_CODE,
  UpdateClientSchema,
  formatMoney,
  sanitizeAmountInput,
  type ClientSummary,
  type UpdateClientInput,
} from '@fio/shared'
import { IconInput, PhoneField } from '@/components/forms/fields'
import { BottomSheet, BottomSheetBody, BottomSheetFooter } from '@/components/ledger/BottomSheet'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { zodFieldErrors, type FieldErrors } from '@/lib/form-errors'

interface Form {
  name: string
  phoneCountryCode: string
  phoneNumber: string
  creditLimit: string
  notes: string
}
type Field = keyof Form

type Initial = { name?: string; phoneNumber?: string }

const fromClient = (c?: ClientSummary | null, initial?: Initial): Form => ({
  name: c?.name ?? initial?.name ?? '',
  phoneCountryCode: c?.phoneCountryCode ?? DEFAULT_PHONE_COUNTRY_CODE,
  phoneNumber: c?.phoneNumber ?? initial?.phoneNumber ?? '',
  creditLimit: c?.creditLimit ?? '',
  notes: c?.notes ?? '',
})

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Si viene, edita; si no, crea. */
  client?: ClientSummary | null
  /** Precarga al crear (p. ej. el texto de una búsqueda sin resultados). */
  initial?: Initial
  onSaved: (client: ClientSummary) => void
}

export function ClientFormSheet({ open, onOpenChange, client, initial, onSaved }: Props) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={client ? 'Editar cliente' : 'Nuevo cliente'}
      description={client ? 'Actualiza sus datos de contacto y crédito' : 'Agrégalo a tu libreta para fiarle'}
    >
      <ClientForm client={client} initial={initial} onClose={() => onOpenChange(false)} onSaved={onSaved} />
    </BottomSheet>
  )
}

/** Se monta en cada apertura del sheet: el estado inicial siempre refleja al cliente actual. */
function ClientForm({ client, initial, onClose, onSaved }: Pick<Props, 'client' | 'initial' | 'onSaved'> & { onClose: () => void }) {
  const { business } = useAuth()
  const currency = business?.currency ?? 'Bs.'
  const [form, setForm] = useState<Form>(() => fromClient(client, initial))
  const [errors, setErrors] = useState<FieldErrors<Field>>({})
  const [saving, setSaving] = useState(false)

  const set = <K extends Field>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => ({ ...e, [k]: undefined }))
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    let payload: unknown
    if (client) {
      const initial = fromClient(client)
      const changes: UpdateClientInput = {}
      if (form.name !== initial.name) changes.name = form.name
      if (form.phoneNumber !== initial.phoneNumber || form.phoneCountryCode !== initial.phoneCountryCode) {
        changes.phoneCountryCode = form.phoneNumber ? form.phoneCountryCode : null
        changes.phoneNumber = form.phoneNumber || null
      }
      if (form.creditLimit !== initial.creditLimit) changes.creditLimit = form.creditLimit || null
      if (form.notes !== initial.notes) changes.notes = form.notes || null
      if (Object.keys(changes).length === 0) return onClose()
      const parsed = UpdateClientSchema.safeParse(changes)
      if (!parsed.success) return setErrors(zodFieldErrors<Field>(parsed.error))
      payload = parsed.data
    } else {
      const parsed = CreateClientSchema.safeParse({
        name: form.name,
        phoneCountryCode: form.phoneCountryCode,
        phoneNumber: form.phoneNumber,
        creditLimit: form.creditLimit || undefined,
        notes: form.notes || undefined,
      })
      if (!parsed.success) return setErrors(zodFieldErrors<Field>(parsed.error))
      payload = parsed.data
    }
    setSaving(true)
    try {
      const saved = client
        ? await api.patch<ClientSummary>(`/clients/${client.id}`, payload)
        : await api.post<ClientSummary>('/clients', payload)
      toast.success(client ? 'Cliente actualizado' : 'Cliente agregado')
      onSaved(saved)
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setErrors({ phoneNumber: err.message })
      else toast.error(err instanceof ApiError ? err.message : 'No se pudo guardar.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BottomSheetBody>
      <form id="client-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <IconInput
          label="Nombre"
          icon={UserRound}
          placeholder="Ej. María Rodríguez"
          autoComplete="off"
          maxLength={80}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          error={errors.name}
        />
        <PhoneField
          countryCode={form.phoneCountryCode}
          number={form.phoneNumber}
          onCountryCodeChange={(v) => set('phoneCountryCode', v)}
          onNumberChange={(v) => set('phoneNumber', v)}
          error={errors.phoneNumber ?? errors.phoneCountryCode}
        />
        <IconInput
          label="Límite de crédito (opcional)"
          icon={CreditCard}
          inputMode="decimal"
          className="[&_input]:money"
          placeholder={business?.defaultCreditLimit ? `${formatMoney(business.defaultCreditLimit, currency)} (del negocio)` : 'Sin límite'}
          adornment={<span className="money shrink-0 text-base font-medium text-slate-500">{currency}</span>}
          value={form.creditLimit}
          onChange={(e) => set('creditLimit', sanitizeAmountInput(e.target.value))}
          error={errors.creditLimit}
          hint="Vacío = usa el límite configurado en Ajustes."
        />
        <div>
          <label htmlFor="client-notes" className="mb-2 flex items-center gap-2 text-[0.95rem] font-medium text-foreground">
            <NotebookPen className="size-4 text-slate-500" aria-hidden="true" /> Notas (opcional)
          </label>
          <textarea
            id="client-notes"
            rows={2}
            maxLength={CLIENT_NOTES_MAX}
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            placeholder="Ej. Vecina de la tienda, paga los viernes"
            className="w-full resize-none rounded-2xl bg-muted px-4 py-3 text-base outline-none placeholder:text-slate-400 focus:bg-card focus:ring-2 focus:ring-primary/60"
          />
        </div>
      </form>
      </BottomSheetBody>
      <BottomSheetFooter>
        <div className="grid grid-cols-[1fr_1.6fr] gap-3">
          <button type="button" onClick={onClose} className="h-13 rounded-2xl border-2 border-slate-300 text-base font-semibold text-slate-800">
            Cancelar
          </button>
          <button
            type="submit"
            form="client-form"
            disabled={saving}
            className="flex h-13 items-center justify-center gap-2 rounded-2xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-60"
          >
            {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
            {client ? 'Guardar cambios' : 'Agregar cliente'}
          </button>
        </div>
      </BottomSheetFooter>
    </>
  )
}

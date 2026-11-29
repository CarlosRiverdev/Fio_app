import { useState } from 'react'
import { BarChart3, CreditCard, Loader2 } from 'lucide-react'
import { MAX_TERM_DAYS, MIN_TERM_DAYS, formatMoney, sanitizeAmountInput, type BusinessProfile } from '@fio/shared'
import { IconInput, TermPills } from '@/components/forms/fields'
import { Money } from '@/components/clients/Money'
import { BottomSheet, BottomSheetBody, BottomSheetFooter } from '@/components/ledger/BottomSheet'
import { Switch } from '@/components/ui/switch'
import { SettingsCard, SettingsRowButton } from './settings-ui'
import { useBusinessPatch } from './use-business-patch'

/** Tarjeta 3 de ajustes.jpg: "Límites y Crédito". */
export function LimitsCard({ business }: { business: BusinessProfile }) {
  const [sheet, setSheet] = useState<'limit' | 'term' | null>(null)
  return (
    <SettingsCard icon={BarChart3} title="Límites y Crédito" subtitle="Configura los límites de tus clientes">
      <SettingsRowButton
        label="Límite de fío por defecto"
        value={
          business.defaultCreditLimit ? (
            <Money amount={business.defaultCreditLimit} currency={business.currency} className="font-medium text-slate-800" />
          ) : (
            'Sin límite'
          )
        }
        onClick={() => setSheet('limit')}
      />
      <SettingsRowButton
        label="Plazo estándar"
        value={<span className="money">{business.defaultTermDays} {business.defaultTermDays === 1 ? 'día' : 'días'}</span>}
        onClick={() => setSheet('term')}
      />
      <BottomSheet open={sheet === 'limit'} onOpenChange={(o) => !o && setSheet(null)} title="Límite de fío por defecto" description="Lo que puede deber cada cliente nuevo">
        <LimitForm business={business} onDone={() => setSheet(null)} />
      </BottomSheet>
      <BottomSheet open={sheet === 'term'} onOpenChange={(o) => !o && setSheet(null)} title="Plazo estándar" description="Vencimiento de un fío anotado sin fecha">
        <TermForm business={business} onDone={() => setSheet(null)} />
      </BottomSheet>
    </SettingsCard>
  )
}

function SaveButton({ disabled, saving }: { disabled: boolean; saving: boolean }) {
  return (
    <button
      type="submit"
      disabled={disabled || saving}
      className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-50"
    >
      {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
      {saving ? 'Guardando…' : 'Guardar'}
    </button>
  )
}

function LimitForm({ business, onDone }: { business: BusinessProfile; onDone: () => void }) {
  const [unlimited, setUnlimited] = useState(business.defaultCreditLimit === null)
  const [amount, setAmount] = useState(business.defaultCreditLimit ?? '')
  const { save, saving } = useBusinessPatch()
  const next = unlimited ? null : amount
  const valid = unlimited || /[1-9]/.test(amount)
  const dirty = next !== business.defaultCreditLimit

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (e) => {
        e.preventDefault()
        if (valid && dirty && (await save({ defaultCreditLimit: next }, 'Límite actualizado'))) onDone()
      }}
    >
      <BottomSheetBody>
        <div className="space-y-4 pt-1">
          <label htmlFor="unlimited" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-muted px-4">
            <span className="text-[0.97rem] font-medium text-slate-900">Sin límite</span>
            <Switch id="unlimited" checked={unlimited} onCheckedChange={setUnlimited} />
          </label>
          {!unlimited ? (
            <IconInput
              label="Monto máximo por cliente"
              icon={CreditCard}
              inputMode="decimal"
              autoFocus
              placeholder="1000"
              className="[&_input]:money"
              adornment={<span className="money shrink-0 text-base font-medium text-slate-500">{business.currency}</span>}
              value={amount}
              onChange={(e) => setAmount(sanitizeAmountInput(e.target.value))}
              hint={
                /[1-9]/.test(amount) ? (
                  <>
                    Cada cliente nuevo podrá deber hasta <span className="money font-medium text-slate-700">{formatMoney(amount, business.currency)}</span>
                  </>
                ) : (
                  'Ingresa un monto mayor a 0'
                )
              }
            />
          ) : (
            <p className="px-1 text-[0.9rem] text-slate-600">Los clientes nuevos podrán fiar sin tope. Puedes fijar un límite propio en cada cliente.</p>
          )}
        </div>
      </BottomSheetBody>
      <BottomSheetFooter>
        <SaveButton disabled={!valid || !dirty} saving={saving} />
      </BottomSheetFooter>
    </form>
  )
}

function TermForm({ business, onDone }: { business: BusinessProfile; onDone: () => void }) {
  const [days, setDays] = useState(business.defaultTermDays)
  const [custom, setCustom] = useState(String(business.defaultTermDays))
  const { save, saving } = useBusinessPatch()
  const valid = Number.isInteger(days) && days >= MIN_TERM_DAYS && days <= MAX_TERM_DAYS

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (e) => {
        e.preventDefault()
        if (valid && days !== business.defaultTermDays && (await save({ defaultTermDays: days }, 'Plazo actualizado'))) onDone()
      }}
    >
      <BottomSheetBody>
        <div className="space-y-4 pt-1">
          <TermPills
            value={days}
            onChange={(v) => {
              setDays(v)
              setCustom(String(v))
            }}
          />
          <div>
            <label htmlFor="custom-term" className="mb-2 block text-[0.95rem] font-medium text-foreground">
              Otro plazo (días)
            </label>
            <input
              id="custom-term"
              inputMode="numeric"
              value={custom}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 2)
                setCustom(v)
                setDays(Number(v))
              }}
              aria-invalid={!valid}
              className="money h-14 w-full rounded-2xl bg-muted px-4 text-base outline-none focus:bg-card focus:ring-2 focus:ring-primary/60"
            />
            <p className={valid ? 'mt-1.5 px-1 text-xs text-muted-foreground' : 'mt-1.5 px-1 text-sm text-destructive'} role={valid ? undefined : 'alert'}>
              Entre {MIN_TERM_DAYS} y {MAX_TERM_DAYS} días.
            </p>
          </div>
        </div>
      </BottomSheetBody>
      <BottomSheetFooter>
        <SaveButton disabled={!valid || days === business.defaultTermDays} saving={saving} />
      </BottomSheetFooter>
    </form>
  )
}

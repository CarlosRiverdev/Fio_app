import { useState, type ReactNode } from 'react'
import { BellRing, ChevronRight, Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ALERT_DAYS_OPTIONS, UpdateBusinessSchema, dailyAlertTimeSchema, type BusinessProfile, type UpdateBusinessInput } from '@fio/shared'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { PillGroup } from '@/components/forms/fields'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { syncDailyAlertNotification } from '@/lib/local-alerts'
import { cn } from '@/lib/utils'

const DAY_OPTIONS = ALERT_DAYS_OPTIONS.map((d) => ({ value: d, label: `${d} ${d === 1 ? 'día' : 'días'} antes` }))

/**
 * "Alertas y Recordatorios Automáticos" (RF-06.1). Cada cambio se guarda al
 * instante (PATCH /business) y afecta la próxima carga de /alerts. El padre la
 * monta con `key={business.updatedAt}` para resincronizar si el perfil cambia fuera.
 */
export function AlertPreferencesCard({ business }: { business: BusinessProfile }) {
  const { setBusiness } = useAuth()
  const [prefs, setPrefs] = useState(business)
  const [time, setTime] = useState(business.dailyAlertTime)
  const [saving, setSaving] = useState(false)

  async function save(patch: UpdateBusinessInput) {
    const parsed = UpdateBusinessSchema.safeParse(patch)
    if (!parsed.success) return
    const previous = prefs
    setPrefs({ ...prefs, ...patch } as BusinessProfile) // optimista
    setSaving(true)
    try {
      const updated = await api.patch<BusinessProfile>('/business', parsed.data)
      setBusiness(updated)
      void syncDailyAlertNotification(updated)
      toast.success('Preferencias de alertas guardadas')
    } catch (e) {
      setPrefs(previous)
      setTime(previous.dailyAlertTime)
      toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar. Intenta de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  // Si el negocio usa una anticipación fuera de los chips (4..14 vía API), se muestra igual.
  const dayOptions = DAY_OPTIONS.some((o) => o.value === prefs.alertDaysBeforeDue)
    ? DAY_OPTIONS
    : [...DAY_OPTIONS, { value: prefs.alertDaysBeforeDue, label: `${prefs.alertDaysBeforeDue} días antes` }]

  return (
    <section aria-labelledby="alerts-prefs-title" className="space-y-1 rounded-3xl bg-card px-4 pt-5 pb-3 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-2 flex items-center gap-2">
        <BellRing className="size-5 text-primary" aria-hidden="true" />
        <h2 id="alerts-prefs-title" className="flex-1 text-base font-semibold text-slate-900">
          Alertas y Recordatorios Automáticos
        </h2>
        {saving ? <Loader2 className="size-4 animate-spin text-slate-400" aria-label="Guardando" /> : null}
      </div>
      <p className="-mt-1 mb-1 text-[0.8rem] text-slate-500">Se guardan al instante.</p>

      <SwitchRow
        id="notify-before-due"
        label="Notificarme antes del vencimiento"
        hint="Alertas de clientes próximos a vencer"
        checked={prefs.notifyBeforeDue}
        onChange={(v) => void save({ notifyBeforeDue: v })}
      />
      <div className={cn('pb-3', !prefs.notifyBeforeDue && 'pointer-events-none opacity-50')} aria-disabled={!prefs.notifyBeforeDue}>
        <p className="mb-2 text-[0.88rem] text-slate-600">Anticipación</p>
        <PillGroup
          label="Días de anticipación"
          options={dayOptions}
          value={prefs.alertDaysBeforeDue}
          onChange={(v) => v !== prefs.alertDaysBeforeDue && void save({ alertDaysBeforeDue: v })}
          className="grid grid-cols-3 gap-2"
          pillClassName="h-11 px-1 text-[0.85rem]"
        />
      </div>

      <div className="border-t border-slate-100" />
      <SwitchRow
        id="daily-overdue"
        label="Alerta diaria de cuentas vencidas"
        hint="Un aviso al día en tu teléfono"
        checked={prefs.dailyOverdueAlertEnabled}
        onChange={(v) => void save({ dailyOverdueAlertEnabled: v })}
      />
      <div className={cn('flex min-h-12 items-center justify-between gap-3 pb-2', !prefs.dailyOverdueAlertEnabled && 'pointer-events-none opacity-50')}>
        <label htmlFor="daily-alert-time" className="text-[0.95rem] text-slate-700">
          Hora de notificación
        </label>
        <input
          id="daily-alert-time"
          type="time"
          step={900}
          value={time}
          disabled={!prefs.dailyOverdueAlertEnabled}
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => {
            if (time !== prefs.dailyAlertTime && dailyAlertTimeSchema.safeParse(time).success) void save({ dailyAlertTime: time })
            else setTime(prefs.dailyAlertTime)
          }}
          className="money h-11 rounded-xl bg-muted px-3 text-[1rem] font-medium text-slate-900 outline-none focus:ring-2 focus:ring-primary/60"
        />
      </div>

      <div className="border-t border-slate-100" />
      <Link to="/settings/templates" className="-mx-1 flex min-h-14 items-center gap-3 rounded-xl px-1 text-[0.95rem] font-semibold text-primary active:bg-muted">
        <WhatsAppIcon className="size-5 shrink-0" strokeWidth={2} aria-hidden="true" />
        <span className="flex-1">Personalizar plantillas de WhatsApp</span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </Link>
    </section>
  )
}

function SwitchRow({ id, label, hint, checked, onChange }: { id: string; label: string; hint: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 py-1.5">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-[0.95rem] font-medium text-slate-900">{label}</span>
        <span className="block text-[0.8rem] text-slate-500">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

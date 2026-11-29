import { useEffect, useRef, useState } from 'react'
import { Clock3, Loader2, RotateCcw, Smile, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  WHATSAPP_TEMPLATE_MAX,
  WHATSAPP_TEMPLATE_META,
  WHATSAPP_TEMPLATE_VARIABLES,
  addDaysIso,
  localIsoDate,
  renderWhatsappTemplate,
  whatsappTemplateBodySchema,
  type WhatsappTemplate,
  type WhatsappTemplateTone,
} from '@fio/shared'
import { DetailLayout } from '@/components/layout/DetailLayout'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'
import { useBack } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const ICON: Record<WhatsappTemplateTone, typeof Smile> = { FRIENDLY: Smile, DUE_TODAY: Clock3, URGENT: TriangleAlert }
const ICON_COLOR: Record<WhatsappTemplateTone, string> = { FRIENDLY: 'text-primary bg-emerald-50', DUE_TODAY: 'text-slate-700 bg-slate-100', URGENT: 'text-red-600 bg-red-50' }

/** Editor de las 3 plantillas de WhatsApp del negocio (RF-06.2). */
export function TemplatesSettingsPage() {
  const back = useBack('/settings')
  const [templates, setTemplates] = useState<WhatsappTemplate[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    api
      .get<WhatsappTemplate[]>('/whatsapp-templates', { signal: ctrl.signal })
      .then(setTemplates)
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof ApiError ? e.message : 'No se pudieron cargar las plantillas.')
      })
    return () => ctrl.abort()
  }, [])

  return (
    <DetailLayout title="Plantillas de WhatsApp" onBack={back}>
      <div className="space-y-4 px-4 pb-8">
        <p className="text-[0.95rem] text-slate-600">
          Personaliza el texto de cada tono. Toca una variable para insertarla: se reemplaza por los datos del cliente al enviar.
        </p>
        {error ? (
          <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : !templates ? (
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-72 rounded-3xl" />)
        ) : (
          templates.map((t) => (
            <TemplateEditor key={t.tone} template={t} onSaved={(u) => setTemplates((list) => list?.map((x) => (x.tone === u.tone ? u : x)) ?? list)} />
          ))
        )}
      </div>
    </DetailLayout>
  )
}

function TemplateEditor({ template, onSaved }: { template: WhatsappTemplate; onSaved: (t: WhatsappTemplate) => void }) {
  const { business } = useAuth()
  const [body, setBody] = useState(template.body)
  const [saving, setSaving] = useState<'save' | 'reset' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const meta = WHATSAPP_TEMPLATE_META[template.tone]
  const Icon = ICON[template.tone]
  const dirty = body !== template.body
  const id = `tpl-${template.tone}`

  const [today] = useState(() => localIsoDate(new Date(), business?.timezone ?? 'America/La_Paz'))
  const sample = renderWhatsappTemplate(body, {
    clientName: 'María Rodríguez',
    businessName: business?.name ?? 'Mi negocio',
    amount: '1450.00',
    currency: business?.currency ?? 'Bs.',
    dueDate: template.tone === 'URGENT' ? addDaysIso(today, -3) : template.tone === 'DUE_TODAY' ? today : addDaysIso(today, 2),
    overdueDays: template.tone === 'URGENT' ? 3 : 0,
  })

  function insert(variable: string) {
    const el = ref.current
    const start = el?.selectionStart ?? body.length
    const end = el?.selectionEnd ?? body.length
    const next = `${body.slice(0, start)}${variable}${body.slice(end)}`.slice(0, WHATSAPP_TEMPLATE_MAX)
    setBody(next)
    setError(null)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + variable.length, start + variable.length)
    })
  }

  async function save(reset = false) {
    if (saving) return
    if (!reset) {
      const parsed = whatsappTemplateBodySchema.safeParse(body)
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? 'Texto inválido')
        return
      }
    }
    setSaving(reset ? 'reset' : 'save')
    try {
      const updated = await api.patch<WhatsappTemplate>(`/whatsapp-templates/${template.tone}`, reset ? { reset: true } : { body: body.trim() })
      onSaved(updated)
      setBody(updated.body)
      setError(null)
      toast.success(reset ? `Plantilla "${meta.name}" restablecida` : `Plantilla "${meta.name}" guardada`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar la plantilla.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-3xl bg-card p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', ICON_COLOR[template.tone])}>
          <Icon className="size-6" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="text-[1.05rem] font-bold text-slate-900">
            {meta.label} <span className="font-normal text-slate-500">{meta.hint}</span>
          </h2>
          <p className="text-[0.8rem] text-slate-500">{template.isCustomized ? 'Personalizada' : 'Texto por defecto'}</p>
        </div>
      </div>

      <label htmlFor={id} className="sr-only">
        Texto de la plantilla {meta.name}
      </label>
      <textarea
        id={id}
        ref={ref}
        value={body}
        rows={5}
        maxLength={WHATSAPP_TEMPLATE_MAX}
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-count`}
        onChange={(e) => {
          setBody(e.target.value)
          setError(null)
        }}
        className={cn(
          'mt-3 w-full resize-y rounded-2xl bg-muted p-3 text-[0.98rem] leading-relaxed text-slate-900 outline-none focus:bg-card focus:ring-2 focus:ring-primary/60',
          error && 'ring-2 ring-destructive/60',
        )}
      />
      <div className="mt-1 flex items-center justify-between gap-2 text-[0.8rem]">
        <span className="text-destructive" role={error ? 'alert' : undefined}>
          {error}
        </span>
        <span id={`${id}-count`} className="money shrink-0 text-slate-500">
          {body.length}/{WHATSAPP_TEMPLATE_MAX}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-2" aria-label="Insertar variable">
        {WHATSAPP_TEMPLATE_VARIABLES.filter((v) => v !== '{dias_retraso}' || template.tone === 'URGENT').map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => insert(v)}
            className="inline-flex h-11 items-center rounded-full bg-accent px-3.5 font-mono text-[0.85rem] font-medium text-primary active:scale-[0.98]"
          >
            {v}
          </button>
        ))}
      </div>

      <p className="mt-4 text-[0.8rem] font-semibold text-slate-500 uppercase">Vista previa</p>
      <p className="mt-1 rounded-2xl rounded-tr-sm bg-[#E7F8E3] px-3.5 py-2.5 text-[0.95rem] leading-relaxed break-words whitespace-pre-wrap text-slate-900">{sample}</p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => void save(true)}
          disabled={!template.isCustomized && !dirty}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border-2 border-slate-300 text-[0.95rem] font-semibold text-slate-800 disabled:opacity-40"
        >
          {saving === 'reset' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
          Restablecer
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving !== null}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-primary text-[0.95rem] font-semibold text-primary-foreground shadow-sm shadow-primary/30 disabled:opacity-50"
        >
          {saving === 'save' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Guardar
        </button>
      </div>
    </section>
  )
}

import { useId, type ComponentProps, type ReactNode } from 'react'
import { ChevronDown, Clock, Info, Phone, type LucideIcon } from 'lucide-react'
import { CURRENCIES, PHONE_COUNTRY_CODES, TERM_DAY_OPTIONS, type Currency } from '@fio/shared'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

const fieldShell =
  'flex h-14 w-full items-center gap-3 rounded-2xl bg-muted px-4 ring-1 ring-transparent transition focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/60 aria-invalid:ring-destructive/70'

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="mt-1.5 px-1 text-sm text-destructive">
      {message}
    </p>
  )
}

interface IconInputProps extends Omit<ComponentProps<'input'>, 'id'> {
  label: string
  icon: LucideIcon
  error?: string
  hint?: ReactNode
  /** Contenido a la izquierda del input dentro del campo (p. ej. "Bs."). */
  adornment?: ReactNode
}

export function IconInput({ label, icon: Icon, error, hint, adornment, className, ...props }: IconInputProps) {
  const id = useId()
  const errId = `${id}-err`
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-[0.95rem] font-medium text-foreground">
        {label}
      </label>
      <div className={fieldShell} aria-invalid={Boolean(error)}>
        <Icon className="size-5 shrink-0 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
        {adornment}
        <input
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-slate-400"
          {...props}
        />
      </div>
      {hint && !error ? <p className="mt-1.5 px-1 text-xs text-muted-foreground">{hint}</p> : null}
      <FieldError id={errId} message={error} />
    </div>
  )
}

interface PhoneFieldProps {
  countryCode: string
  number: string
  onCountryCodeChange: (v: string) => void
  onNumberChange: (v: string) => void
  onBlur?: () => void
  error?: string
}

export function PhoneField({ countryCode, number, onCountryCodeChange, onNumberChange, onBlur, error }: PhoneFieldProps) {
  const id = useId()
  const errId = `${id}-err`
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[0.95rem] font-medium text-foreground">
        Teléfono para WhatsApp
      </label>
      <div className={cn(fieldShell, 'gap-0 pr-0')} aria-invalid={Boolean(error)}>
        <Phone className="size-5 shrink-0 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
        {/* Select nativo invisible encima: muestra sólo el código como en el mockup y
            abre el selector del sistema (accesible y cómodo en móvil). */}
        <div className="relative flex h-full shrink-0 items-center gap-1.5 pr-1 pl-3">
          <span className="text-base text-foreground">{countryCode}</span>
          <ChevronDown className="size-4 text-slate-500" aria-hidden="true" />
          <select
            aria-label="Código de país"
            value={countryCode}
            onChange={(e) => onCountryCodeChange(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          >
            {PHONE_COUNTRY_CODES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.code} {c.country}
              </option>
            ))}
          </select>
        </div>
        <span className="mx-2 h-7 w-px shrink-0 bg-slate-300" aria-hidden="true" />
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="70000000"
          value={number}
          onChange={(e) => onNumberChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent pr-4 text-base text-foreground outline-none placeholder:text-slate-400"
        />
      </div>
      <FieldError id={errId} message={error} />
    </div>
  )
}

interface PillOption<T> {
  value: T
  label: ReactNode
}

interface PillGroupProps<T extends string | number> {
  label: string
  options: readonly PillOption<T>[]
  value: T
  onChange: (v: T) => void
  className?: string
  pillClassName?: string
}

/** Grupo de pills de selección única (role=radiogroup, táctil >= 48px). */
export function PillGroup<T extends string | number>({ label, options, value, onChange, className, pillClassName }: PillGroupProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={className}>
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-12 min-w-0 items-center justify-center gap-2 rounded-full px-3 text-base font-medium whitespace-nowrap transition active:scale-[0.98] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              active ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'bg-muted text-foreground hover:bg-slate-200',
              pillClassName,
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }))

export function CurrencyPills({ value, onChange }: { value: Currency; onChange: (v: Currency) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <span className="text-[0.95rem] font-medium text-foreground">Moneda principal</span>
      <PillGroup
        label="Moneda principal"
        options={CURRENCY_OPTIONS}
        value={value}
        onChange={onChange}
        className="grid flex-1 grid-cols-3 gap-2 min-[400px]:max-w-[15rem]"
      />
    </div>
  )
}

const TERM_OPTIONS = TERM_DAY_OPTIONS.map((d) => ({
  value: d,
  label: (
    <>
      <Clock className="size-[1.1rem] shrink-0" strokeWidth={2} aria-hidden="true" />
      {d} días
    </>
  ),
}))

export function TermPills({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-1">
        <span className="text-[0.95rem] font-medium text-foreground">Plazo de cobro por defecto</span>
        <Popover>
          <PopoverTrigger
            type="button"
            aria-label="¿Cómo se usa el plazo de cobro?"
            className="-my-2 inline-flex size-11 items-center justify-center rounded-full text-slate-500 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Info className="size-5" strokeWidth={1.75} />
          </PopoverTrigger>
          <PopoverContent align="start">
            <p className="font-medium">¿Para qué sirve?</p>
            <p className="mt-1 text-muted-foreground">
              Cuando anotes un fío sin fecha, su vencimiento será la fecha del fío más estos días. Te avisaremos antes de
              que venza. Puedes cambiarlo por cliente o en cada fío.
            </p>
          </PopoverContent>
        </Popover>
      </div>
      <PillGroup
        label="Plazo de cobro por defecto"
        options={TERM_OPTIONS}
        value={value as (typeof TERM_DAY_OPTIONS)[number]}
        onChange={onChange}
        className="grid grid-cols-3 gap-2"
        pillClassName="px-2 text-[0.95rem]"
      />
    </div>
  )
}

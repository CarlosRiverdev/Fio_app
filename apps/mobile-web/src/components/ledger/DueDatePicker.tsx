import { useState } from 'react'
import { es } from 'date-fns/locale'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatIsoDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

/** "YYYY-MM-DD" <-> Date local (medianoche): el calendario trabaja en fechas de calendario, no instantes. */
const isoToDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}
const dateToIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

interface Props {
  id?: string
  value: string
  /** Fecha mínima seleccionable (hoy del negocio). */
  min: string
  onChange: (iso: string) => void
}

/** Botón desplegable con calendario (react-day-picker, español, semana desde lunes). */
export function DueDatePicker({ id, value, min, onChange }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        type="button"
        aria-label={`Fecha de vencimiento: ${formatIsoDate(value)}. Cambiar`}
        className={cn(
          'flex h-12 w-full items-center gap-3 rounded-xl border-2 bg-card px-3.5 text-left transition',
          open ? 'border-primary/70' : 'border-slate-200',
        )}
      >
        <CalendarDays className="size-5 shrink-0 text-slate-500" aria-hidden="true" />
        <span className="money flex-1 text-base text-slate-900">{formatIsoDate(value)}</span>
        <ChevronDown className={cn('size-5 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-1">
        <Calendar
          mode="single"
          locale={es}
          weekStartsOn={1}
          required
          selected={isoToDate(value)}
          defaultMonth={isoToDate(value)}
          disabled={{ before: isoToDate(min) }}
          onSelect={(d) => {
            if (!d) return
            onChange(dateToIso(d))
            setOpen(false)
          }}
          // Celdas de 44px: objetivo táctil cómodo en móvil.
          className="p-1.5 [--cell-size:--spacing(11)]"
        />
      </PopoverContent>
    </Popover>
  )
}

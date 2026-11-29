import type { ReactNode } from 'react'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

/** Tarjeta de Ajustes con ícono circular, título y subtítulo (ajustes.jpg). */
export function SettingsCard({
  icon: Icon,
  title,
  subtitle,
  action,
  children,
  className,
}: {
  icon: LucideIcon
  title: string
  subtitle: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const id = `card-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`
  return (
    <section aria-labelledby={id} className={cn('overflow-hidden rounded-3xl bg-card px-4 pt-4 shadow-sm ring-1 ring-slate-200/70', className)}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
          <Icon className="size-6" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-[1.05rem] leading-tight font-semibold text-slate-900">
            {title}
          </h2>
          <p className="mt-0.5 text-[0.85rem] text-slate-500">{subtitle}</p>
        </div>
        {action}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  )
}

interface RowProps {
  icon?: LucideIcon
  label: string
  value?: ReactNode
  tone?: 'default' | 'danger'
  className?: string
}

function RowBody({ icon: Icon, label, value, tone = 'default' }: RowProps) {
  return (
    <>
      {Icon ? <Icon className={cn('size-5 shrink-0', tone === 'danger' ? 'text-red-600' : 'text-slate-600')} strokeWidth={1.75} aria-hidden="true" /> : null}
      <span className={cn('min-w-0 flex-1 text-[0.97rem]', tone === 'danger' ? 'font-medium text-red-600' : 'text-slate-800')}>{label}</span>
      {value !== undefined ? <span className="shrink-0 text-[0.95rem] text-slate-600">{value}</span> : null}
      <ChevronRight className={cn('size-5 shrink-0', tone === 'danger' ? 'text-red-500' : 'text-slate-400')} aria-hidden="true" />
    </>
  )
}

const rowClass = (tone: RowProps['tone'], className?: string) =>
  cn(
    'flex min-h-14 w-full items-center gap-3 border-t border-slate-100 text-left transition first:border-t-0 active:bg-slate-50',
    tone === 'danger' && '-mx-4 w-[calc(100%+2rem)] border-t-0 bg-red-50 px-4 active:bg-red-100',
    className,
  )

/** Fila tocable que abre una edición rápida (sheet). */
export function SettingsRowButton({ onClick, ...props }: RowProps & { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={rowClass(props.tone, props.className)}>
      <RowBody {...props} />
    </button>
  )
}

/** Fila que navega a otra vista. */
export function SettingsRowLink({ to, ...props }: RowProps & { to: string }) {
  return (
    <Link to={to} className={rowClass(props.tone, props.className)}>
      <RowBody {...props} />
    </Link>
  )
}

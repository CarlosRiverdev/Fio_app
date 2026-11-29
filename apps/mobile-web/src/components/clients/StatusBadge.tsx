import { Clock } from 'lucide-react'
import { DebtStatus } from '@fio/shared'
import { STATUS_META } from '@/lib/client-display'
import { cn } from '@/lib/utils'

export function StatusBadge({ status, className }: { status: DebtStatus; className?: string }) {
  const meta = STATUS_META[status]
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[0.8rem] font-medium whitespace-nowrap', meta.badge, className)}>
      {status === DebtStatus.PENDING ? (
        <Clock className="size-3.5" aria-hidden="true" />
      ) : (
        <span className={cn('size-1.5 rounded-full', status === DebtStatus.OVERDUE ? 'bg-red-600' : 'bg-slate-500')} aria-hidden="true" />
      )}
      {meta.label}
    </span>
  )
}

import { Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Ícono de la app: cuadrado redondeado esmeralda con billetera blanca. */
export function AppIcon({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex size-24 items-center justify-center rounded-[1.75rem] bg-linear-to-br from-[#10B981] to-[#047857] shadow-lg shadow-primary/25',
        className,
      )}
    >
      <Wallet className="size-12 text-white" strokeWidth={1.75} aria-hidden="true" />
    </div>
  )
}

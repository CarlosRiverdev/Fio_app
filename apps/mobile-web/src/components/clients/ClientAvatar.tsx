import { initials } from '@/lib/client-display'
import { cn } from '@/lib/utils'

const PALETTE = [
  'bg-red-100 text-red-600',
  'bg-blue-100 text-blue-600',
  'bg-violet-100 text-violet-600',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-600',
  'bg-sky-100 text-sky-700',
]

function colorFor(seed: string): string {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]!
}

export function ClientAvatar({ name, seed, className }: { name: string; seed: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('flex size-12 shrink-0 items-center justify-center rounded-full text-base font-semibold', colorFor(seed), className)}
    >
      {initials(name)}
    </span>
  )
}

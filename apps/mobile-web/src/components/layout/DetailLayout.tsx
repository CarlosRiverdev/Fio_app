import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'

/** Vista enfocada (sin barra inferior): volver, título centrado y acción opcional. */
export function DetailLayout({
  title,
  onBack,
  action,
  children,
}: {
  title: string
  onBack: () => void
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-md pb-safe">
      <header className="sticky top-0 z-30 grid grid-cols-[2.75rem_1fr_2.75rem] items-center bg-background/95 px-3 pt-[calc(0.5rem+var(--safe-top))] pb-2 backdrop-blur">
        <button type="button" onClick={onBack} aria-label="Volver" className="flex size-11 items-center justify-center rounded-full text-slate-800 hover:bg-muted">
          <ArrowLeft className="size-6" />
        </button>
        <h1 className="truncate text-center text-[1.15rem] font-semibold text-slate-900">{title}</h1>
        <div className="flex justify-end">{action}</div>
      </header>
      {children}
    </div>
  )
}


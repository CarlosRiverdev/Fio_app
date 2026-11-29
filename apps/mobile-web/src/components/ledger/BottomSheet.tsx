import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'

interface BottomSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  /** Normalmente <BottomSheetBody> + <BottomSheetFooter>. Se desmonta al cerrar (estado fresco en cada apertura). */
  children: ReactNode
}

export function BottomSheetBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
}

export function BottomSheetFooter({ children }: { children: ReactNode }) {
  return <div className="border-t border-slate-100 px-5 pt-3 pb-[calc(0.75rem+var(--safe-bottom))]">{children}</div>
}

/** Bottom sheet móvil: asa superior, título, cuerpo con scroll y pie fijo con safe-area. */
export function BottomSheet({ open, onOpenChange, title, description, children }: BottomSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        // Sin autofoco al abrir: evita el anillo de foco en el primer botón y que el
        // teclado móvil aparezca antes de que el usuario toque un campo.
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="mx-auto max-h-[92dvh] w-full max-w-md gap-0 rounded-t-3xl border-0 bg-card p-0"
      >
        <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
          <span className="h-1.5 w-12 rounded-full bg-slate-300" />
        </div>
        <div className="px-5 pt-1 pb-2.5">
          <SheetTitle className="text-[1.45rem] leading-tight font-bold tracking-tight text-slate-900">{title}</SheetTitle>
          {description ? <SheetDescription className="mt-0.5 text-[0.92rem] text-slate-500">{description}</SheetDescription> : null}
        </div>
        {children}
      </SheetContent>
    </Sheet>
  )
}

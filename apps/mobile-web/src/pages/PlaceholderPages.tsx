import { BarChart3, BookOpen, Wallet, type LucideIcon } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { useAuth } from '@/auth/auth-context'

function ComingSoon({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="mx-5 flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-12 text-center shadow-sm ring-1 ring-slate-200/70">
      <span className="flex size-14 items-center justify-center rounded-full bg-accent">
        <Icon className="size-7 text-primary" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="text-slate-600">{text}</p>
    </div>
  )
}

export function HomePage() {
  const { business } = useAuth()
  return (
    <>
      <PageHeader title={business?.name ?? 'Inicio'} subtitle="Resumen de tus fíos" />
      <ComingSoon icon={Wallet} text="Aquí verás cuánto te deben y quién está por vencer." />
    </>
  )
}

export function ClientsPage() {
  return (
    <>
      <PageHeader title="Libreta" subtitle="Tus clientes y sus saldos" />
      <ComingSoon icon={BookOpen} text="Pronto podrás anotar clientes y fíos aquí." />
    </>
  )
}

export function ReportsPage() {
  return (
    <>
      <PageHeader title="Reportes" subtitle="Cobros y deudas por período" />
      <ComingSoon icon={BarChart3} text="Los reportes llegarán en una próxima etapa." />
    </>
  )
}

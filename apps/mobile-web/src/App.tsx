import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Toaster } from '@/components/ui/sonner'
import { DebtStatus } from '@fio/shared'
import { toast } from 'sonner'

const statusStyles: Record<DebtStatus, { label: string; className: string }> = {
  [DebtStatus.UP_TO_DATE]: { label: 'Al día', className: 'bg-success text-success-foreground' },
  [DebtStatus.PENDING]: { label: 'Pendiente', className: 'bg-warning text-warning-foreground' },
  [DebtStatus.OVERDUE]: { label: 'Vencido', className: 'bg-destructive text-destructive-foreground' },
}

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })

function App() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 pt-safe pb-safe">
      <header className="pt-4">
        <h1 className="text-2xl font-semibold">Fío App</h1>
        <p className="text-sm text-muted-foreground">Entorno base listo</p>
      </header>

      <Card>
        <CardHeader>
          <CardDescription>Total por cobrar</CardDescription>
          <CardTitle className="money text-3xl">{money.format(1250000)}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {Object.values(statusStyles).map((s) => (
            <Badge key={s.label} className={s.className}>
              {s.label}
            </Badge>
          ))}
        </CardContent>
      </Card>

      <Button onClick={() => toast.success('Tokens y componentes funcionando')}>Probar</Button>
      <Toaster richColors position="top-center" />
    </div>
  )
}

export default App

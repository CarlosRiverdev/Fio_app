import type { LastMovement } from '@fio/shared'
import { Money } from '@/components/clients/Money'
import { relativeDay } from '@/lib/dates'

/** "Último fío: Hace 3 días" · "Abonó Bs. 300,00 hoy" · "Sin movimientos aún". */
export function LastMovementText({ movement, currency, timezone }: { movement: LastMovement | null; currency: string; timezone: string }) {
  if (!movement) return <>Sin movimientos aún</>
  const when = relativeDay(movement.createdAt, timezone)
  if (movement.type === 'FIO') return <>Último fío: {when}</>
  return (
    <>
      Abonó <Money amount={movement.amount} currency={currency} /> {when.toLowerCase()}
    </>
  )
}

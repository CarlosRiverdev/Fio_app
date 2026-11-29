import { localIsoDate } from '@fio/shared'

const clean = (s: string) => s.replace(/\./g, '').replace(/\s+/g, ' ').trim()

/** "Hoy" | "Ayer" | "Hace 3 días" según el calendario del negocio. */
export function relativeDay(iso: string, timeZone: string, now = new Date()): string {
  const a = Date.parse(localIsoDate(now, timeZone))
  const b = Date.parse(localIsoDate(new Date(iso), timeZone))
  const days = Math.round((a - b) / 86_400_000)
  if (days <= 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  return `Hace ${days} días`
}

/** Fecha y hora de un movimiento: { date: "12 abr 2024", time: "10:24 a.m." }. */
export function movementDateTime(iso: string, timeZone: string): { date: string; time: string } {
  const d = new Date(iso)
  const date = clean(new Intl.DateTimeFormat('es', { timeZone, day: '2-digit', month: 'short', year: 'numeric' }).format(d))
  const time = new Intl.DateTimeFormat('es', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true })
    .format(d)
    .replace(/\s*a\.?\s*m\.?/i, ' a.m.')
    .replace(/\s*p\.?\s*m\.?/i, ' p.m.')
  return { date, time }
}

/** "2024-04-19" -> "19 abr 2024" (fecha de calendario, sin zona). */
export function formatIsoDate(isoDate: string): string {
  return clean(
    new Intl.DateTimeFormat('es', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(
      new Date(`${isoDate}T00:00:00Z`),
    ),
  )
}

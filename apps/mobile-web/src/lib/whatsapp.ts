/** Enlace wa.me (sólo dígitos: código de país + número). */
export function whatsappUrl(countryCode: string | null, number: string | null, text?: string): string | null {
  if (!number) return null
  const digits = `${(countryCode ?? '').replace(/\D/g, '')}${number.replace(/\D/g, '')}`
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

/** "+52 55 1234 5678" para mostrar. */
export function formatPhone(countryCode: string | null, number: string | null): string | null {
  if (!number) return null
  const d = number.replace(/\D/g, '')
  const tail = d.slice(-8)
  const grouped = [d.slice(0, -8), tail.slice(0, -4), tail.slice(-4)].filter(Boolean).join(' ')
  return `${countryCode ?? ''} ${grouped}`.trim()
}

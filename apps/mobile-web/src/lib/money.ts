/**
 * Formatea un monto decimal transportado como string ("1500.5") SIN pasar por
 * float: separa enteros/decimales y agrupa miles con punto (es-BO).
 */
export function formatMoney(amount: string, currency: string): string {
  const [intRaw = '0', dec = ''] = amount.split('.')
  const int = intRaw.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${currency} ${int},${dec.padEnd(2, '0').slice(0, 2)}`
}

/** Deja sólo dígitos y un separador decimal (acepta coma), máx. 2 decimales. */
export function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(',', '.').replace(/[^\d.]/g, '')
  const [int = '', ...rest] = cleaned.split('.')
  if (rest.length === 0) return int.slice(0, 10)
  return `${int.slice(0, 10)}.${rest.join('').slice(0, 2)}`
}

import { formatMoneyParts } from '@fio/shared'
import { cn } from '@/lib/utils'

interface MoneyProps {
  amount: string
  currency: string
  /** Muestra "+" en positivos (timeline). */
  signed?: boolean
  /** Fuerza un signo (p. ej. "-" para abonos). */
  forceSign?: '+' | '-'
  /** Valor absoluto (para "Saldo a favor"). */
  absolute?: boolean
  showCode?: boolean
  className?: string
  codeClassName?: string
}

/** Monto con cifras tabulares (.money). Nunca convierte a float. */
export function Money({ amount, currency, signed, forceSign, absolute, showCode, className, codeClassName }: MoneyProps) {
  const p = formatMoneyParts(absolute ? amount.replace(/^-/, '') : amount, currency, { signed })
  const sign = forceSign ?? p.sign
  return (
    <span className={cn('money', className)}>
      {sign}
      {p.symbol}
      {p.space && p.symbol ? ' ' : ''}
      {p.value}
      {showCode && p.code ? <span className={cn('ml-1 text-[0.6em] font-medium', codeClassName)}>{p.code}</span> : null}
    </span>
  )
}

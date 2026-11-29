export const FIOS_COLOR = '#059669'
export const PAYMENTS_COLOR = '#6ee7b7'

/** Techo del eje Y en centavos = 4 × un paso "redondo" (1, 2, 2.5, 5 × 10^n): marcas limpias (1k, 2k, 3k, 4k). */
export function niceMax(maxCents: bigint): bigint {
  if (maxCents <= 0n) return 100_000n // 1k por defecto: ejes visibles sin datos
  const rawStep = Number(maxCents) / 100 / 4
  const pow = 10 ** Math.floor(Math.log10(rawStep))
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow >= rawStep) ?? 10
  return BigInt(Math.round(step * pow * 100)) * 4n
}

/** 8000 -> "8k", 2500 -> "2.5k", 1500000 -> "1.5M", 500 -> "500". */
export function compactNumber(cents: bigint): string {
  const v = Number(cents) / 100
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))
  if (v >= 1_000_000) return `${fmt(v / 1_000_000)}M`
  if (v >= 1000) return `${fmt(v / 1000)}k`
  return fmt(v)
}

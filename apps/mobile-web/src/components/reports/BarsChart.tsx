import { useState } from 'react'
import { formatMoney, toCents, type ReportSeriesPoint } from '@fio/shared'
import { cn } from '@/lib/utils'
import { FIOS_COLOR, PAYMENTS_COLOR, compactNumber, niceMax } from './chart-utils'

/**
 * Barras agrupadas Fíos vs. Cobros (DOM + porcentajes): se adapta a cualquier
 * ancho sin desbordar, el texto no se deforma y cada grupo es un botón táctil
 * que muestra el detalle exacto (tooltip) con la moneda del negocio.
 */
export function BarsChart({ series, currency }: { series: ReportSeriesPoint[]; currency: string }) {
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(series.reduce((m, p) => [toCents(p.fios), toCents(p.payments), m].reduce((a, b) => (a > b ? a : b)), 0n))
  const ticks = [4n, 3n, 2n, 1n, 0n].map((k) => (max * k) / 4n)
  const pct = (amount: string) => (max === 0n ? 0 : Math.min(100, (Number(toCents(amount)) / Number(max)) * 100))
  const sel = active !== null ? series[active] : null
  const n = series.length

  return (
    <div className="relative mt-3 select-none" onMouseLeave={() => setActive(null)}>
      {/* pt-4: espacio para la etiqueta del tope del eje Y. */}
      <div className="pt-4">
        {/* Área de barras: el eje Y va superpuesto sobre las líneas guía para que cada
            columna use todo el ancho (>= 44 px de área táctil incluso con 7 barras a 360 px). */}
        <div className="relative h-44 min-w-0">
          {ticks.map((t, i) => (
            <div key={i} aria-hidden="true" className={cn('absolute inset-x-0 border-t', i === 4 ? 'border-slate-300' : 'border-slate-100')} style={{ top: `${(i / 4) * 100}%` }}>
              {i < 4 ? (
                <span className="money pointer-events-none absolute left-0 z-[1] -translate-y-full rounded bg-card/85 px-0.5 text-[0.68rem] leading-4 text-slate-400">
                  {compactNumber(t)}
                </span>
              ) : null}
            </div>
          ))}
          <div className="absolute inset-0 flex items-end">
            {series.map((p, i) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setActive(active === i ? null : i)}
                onMouseEnter={() => setActive(i)}
                aria-label={`${p.label}: fíos ${formatMoney(p.fios, currency)}, cobros ${formatMoney(p.payments, currency)}`}
                aria-pressed={active === i}
                className={cn('flex h-full min-w-0 flex-1 items-end justify-center gap-[3px] rounded-md px-[4px] transition-colors', active === i && 'bg-emerald-50/70')}
              >
                <span className="w-[42%] max-w-6 rounded-t-md transition-[height]" style={{ height: `${pct(p.fios)}%`, background: FIOS_COLOR, minHeight: toCents(p.fios) > 0n ? 2 : 0 }} />
                <span className="w-[42%] max-w-6 rounded-t-md transition-[height]" style={{ height: `${pct(p.payments)}%`, background: PAYMENTS_COLOR, minHeight: toCents(p.payments) > 0n ? 2 : 0 }} />
              </button>
            ))}
          </div>

          {sel && active !== null ? (
            <div
              role="status"
              className="pointer-events-none absolute top-0 z-10 w-44 rounded-xl bg-slate-900 px-3 py-2 text-[0.78rem] whitespace-nowrap text-white shadow-lg"
              // Centrado sobre el grupo pero siempre dentro del área del gráfico (nunca desborda la página).
              style={{ left: `clamp(0px, calc(${((active + 0.5) / n) * 100}% - 5.5rem), calc(100% - 11rem))` }}
            >
              <p className="font-semibold">{sel.label}</p>
              <p className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: FIOS_COLOR }} /> Fíos <span className="money ml-auto pl-2 font-semibold">{formatMoney(sel.fios, currency)}</span>
              </p>
              <p className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: PAYMENTS_COLOR }} /> Cobros <span className="money ml-auto pl-2 font-semibold">{formatMoney(sel.payments, currency)}</span>
              </p>
            </div>
          ) : null}
        </div>
      </div>
      {/* Eje X */}
      <div className="mt-1.5 flex" aria-hidden="true">
        {series.map((p) => (
          <span key={p.label} className="min-w-0 flex-1 truncate text-center text-[0.75rem] text-slate-500">
            {p.label}
          </span>
        ))}
      </div>
    </div>
  )
}

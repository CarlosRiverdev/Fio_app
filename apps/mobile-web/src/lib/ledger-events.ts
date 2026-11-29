/**
 * "Algo cambió en saldos" (fío/abono guardado). Las vistas abiertas (Home,
 * Libreta) se refrescan solas, aunque el formulario se haya abierto desde el
 * asistente de voz en otra pestaña.
 */
const bus = new EventTarget()
const EVENT = 'ledger:changed'

export function emitLedgerChanged(): void {
  bus.dispatchEvent(new Event(EVENT))
}

export function onLedgerChanged(cb: () => void): () => void {
  bus.addEventListener(EVENT, cb)
  return () => bus.removeEventListener(EVENT, cb)
}

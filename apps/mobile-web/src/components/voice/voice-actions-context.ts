import { createContext, useContext } from 'react'
import type { FioPrefill, PickedClient } from '@/components/ledger/AnotarFioSheet'
import type { PaymentPrefillState } from './voice-routing'

export interface VoiceActions {
  /** Abre el asistente de voz encima de la pestaña actual. */
  openVoice: () => void
  /** Abre "Anotar Nuevo Fío" global (prellenado si viene de la voz). */
  openFio: (client?: PickedClient, prefill?: FioPrefill) => void
  /** Selector de clientes con deuda -> /clients/:id/pay (con prefill opcional). */
  openPayPicker: (prefill?: PaymentPrefillState) => void
}

export const VoiceActionsContext = createContext<VoiceActions | null>(null)

export function useVoiceActions(): VoiceActions {
  const ctx = useContext(VoiceActionsContext)
  if (!ctx) throw new Error('useVoiceActions debe usarse dentro de <VoiceActionsProvider>')
  return ctx
}

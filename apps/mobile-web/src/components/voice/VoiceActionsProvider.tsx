import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { DebtorsSheet } from '@/components/home/DebtorsSheet'
import { AnotarFioSheet, type FioPrefill, type PickedClient } from '@/components/ledger/AnotarFioSheet'
import { VoiceActionsContext } from './voice-actions-context'
import { VoiceAssistantOverlay } from './VoiceAssistantOverlay'
import type { PaymentPrefillState } from './voice-routing'

/**
 * Monta (una sola vez, en el AppShell) el asistente de voz y los formularios que
 * puede abrir: así un fío dictado en Libreta, Reportes o Ajustes se prellena
 * ahí mismo, sin cambiar de pestaña.
 */
export function VoiceActionsProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [voiceOpen, setVoiceOpen] = useState(false)
  // `key` fuerza un formulario nuevo (estado y idempotencyKey frescos) por apertura.
  const [fio, setFio] = useState<{ open: boolean; key: number; client?: PickedClient; prefill?: FioPrefill }>({ open: false, key: 0 })
  const [pay, setPay] = useState<{ open: boolean; prefill?: PaymentPrefillState }>({ open: false })

  const openVoice = useCallback(() => setVoiceOpen(true), [])
  const openFio = useCallback(
    (client?: PickedClient, prefill?: FioPrefill) => setFio((f) => ({ open: true, key: f.key + 1, client, prefill })),
    [],
  )
  const openPayPicker = useCallback((prefill?: PaymentPrefillState) => setPay({ open: true, prefill }), [])
  const value = useMemo(() => ({ openVoice, openFio, openPayPicker }), [openVoice, openFio, openPayPicker])

  return (
    <VoiceActionsContext.Provider value={value}>
      {children}
      {voiceOpen ? <VoiceAssistantOverlay onClose={() => setVoiceOpen(false)} /> : null}
      <AnotarFioSheet
        key={fio.key}
        open={fio.open}
        onOpenChange={(open) => setFio((f) => ({ ...f, open }))}
        client={fio.client}
        prefill={fio.prefill}
      />
      <DebtorsSheet
        open={pay.open}
        onOpenChange={(open) => setPay((p) => ({ ...p, open }))}
        title="Registrar Pago"
        description="Elige a quién le vas a cobrar"
        scope="WITH_DEBT"
        empty="Nadie te debe por ahora. 🎉"
        onPick={(c) => {
          setPay({ open: false })
          navigate(`/clients/${c.id}/pay`, pay.prefill ? { state: { prefill: pay.prefill } } : undefined)
        }}
      />
    </VoiceActionsContext.Provider>
  )
}

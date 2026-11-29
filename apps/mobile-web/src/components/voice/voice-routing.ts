import { VoiceIntentType, normalizeAmount, type ParseVoiceResponse, type PaymentMethod, type VoiceMatchedClient } from '@fio/shared'
import type { FioAiField, FioPrefill, PickedClient } from '@/components/ledger/AnotarFioSheet'

/**
 * Traduce la respuesta de POST /voice-ai/parse al siguiente paso de la UI.
 * Human-in-the-loop (RF-05.4): ninguna rama guarda nada; sólo abre formularios
 * prellenados, muestra tarjetas de consulta o pide aclaración.
 */
export type VoiceStep =
  | { kind: 'fio'; client?: PickedClient; prefill: FioPrefill }
  | { kind: 'payment'; clientId: string; prefill: PaymentPrefillState }
  | { kind: 'payment-pick'; prefill: PaymentPrefillState; spokenName: string | null }
  | { kind: 'query'; client: VoiceMatchedClient }
  | { kind: 'reminder'; client: VoiceMatchedClient }
  | { kind: 'disambiguate'; intent: ActionIntent; candidates: VoiceMatchedClient[]; spokenName: string | null }
  | { kind: 'error'; message: string }

export type ActionIntent = 'CREATE_FIO' | 'REGISTER_PAYMENT' | 'QUERY_BALANCE' | 'SEND_REMINDER'

/** Lo que RegisterPaymentPage lee de location.state.prefill. */
export interface PaymentPrefillState {
  amount?: string
  method?: PaymentMethod
  voiceTranscript?: string
  aiFields?: Array<'amount' | 'method'>
}

export const toPickedClient = (c: VoiceMatchedClient): PickedClient => ({
  id: c.id,
  name: c.name,
  phoneCountryCode: c.phoneCountryCode,
  phoneNumber: c.phoneNumber,
  termDays: c.termDays,
})

function fioPrefill(res: ParseVoiceResponse, opts: { clientByAi: boolean; newClientName?: string }): FioPrefill {
  const p = res.parsed!
  const aiFields: FioAiField[] = []
  const prefill: FioPrefill = { voiceTranscript: res.transcript }
  if (opts.clientByAi) aiFields.push('client')
  if (opts.newClientName) prefill.newClientName = opts.newClientName
  if (p.amount) {
    prefill.amount = normalizeAmount(p.amount) // "820" -> "820.00" (exacto, sin float)
    aiFields.push('amount')
  }
  // Una fecha que no se dictó (plazo por defecto) no se marca como IA: el sheet
  // calcula su propio default con el plazo del cliente.
  if (p.dueDate && !res.dueDateFromDefault) {
    prefill.dueDate = p.dueDate
    aiFields.push('dueDate')
  }
  if (p.notes) {
    prefill.notes = p.notes.slice(0, 200)
    aiFields.push('notes')
  }
  prefill.aiFields = aiFields
  return prefill
}

function paymentPrefill(res: ParseVoiceResponse): PaymentPrefillState {
  const p = res.parsed!
  const aiFields: Array<'amount' | 'method'> = []
  const prefill: PaymentPrefillState = { voiceTranscript: res.transcript }
  if (p.amount) {
    prefill.amount = normalizeAmount(p.amount)
    aiFields.push('amount')
  }
  if (p.paymentMethod) {
    prefill.method = p.paymentMethod
    aiFields.push('method')
  }
  prefill.aiFields = aiFields
  return prefill
}

/** Paso a seguir con un cliente ya decidido (por la IA o elegido por el usuario). */
export function stepForClient(
  intent: ActionIntent,
  res: ParseVoiceResponse,
  client: VoiceMatchedClient,
  chosenByUser: boolean,
): VoiceStep {
  switch (intent) {
    case 'CREATE_FIO':
      return { kind: 'fio', client: toPickedClient(client), prefill: fioPrefill(res, { clientByAi: !chosenByUser }) }
    case 'REGISTER_PAYMENT':
      return { kind: 'payment', clientId: client.id, prefill: paymentPrefill(res) }
    case 'QUERY_BALANCE':
      return { kind: 'query', client }
    case 'SEND_REMINDER':
      return { kind: 'reminder', client }
  }
}

/** "Es un cliente nuevo" desde la desambiguación (sólo tiene sentido para fíos). */
export function stepForNewClient(res: ParseVoiceResponse, name: string): VoiceStep {
  return { kind: 'fio', prefill: fioPrefill(res, { clientByAi: true, newClientName: name }) }
}

export function routeVoiceResponse(res: ParseVoiceResponse): VoiceStep {
  const p = res.parsed
  if (!p || p.intent === VoiceIntentType.UNKNOWN) {
    return { kind: 'error', message: res.fallbackReason ?? 'No reconocí qué operación quieres hacer.' }
  }
  const intent = p.intent as ActionIntent
  const spoken = p.clientName
  const suggested = res.suggestedClientId ? res.matchedClients.find((c) => c.id === res.suggestedClientId) : undefined

  if (suggested) return stepForClient(intent, res, suggested, false)

  // Sin ganador claro pero con candidatos parecidos: preguntar antes de abrir nada.
  if (res.matchedClients.length > 0) {
    return { kind: 'disambiguate', intent, candidates: res.matchedClients, spokenName: spoken }
  }

  // Ningún cliente coincide.
  switch (intent) {
    case 'CREATE_FIO':
      return spoken
        ? stepForNewClient(res, spoken)
        : { kind: 'fio', prefill: fioPrefill(res, { clientByAi: false }) }
    case 'REGISTER_PAYMENT':
      return { kind: 'payment-pick', prefill: paymentPrefill(res), spokenName: spoken }
    case 'QUERY_BALANCE':
    case 'SEND_REMINDER':
      return {
        kind: 'error',
        message: spoken
          ? `No encontré a «${spoken}» en tu libreta. Revisa el nombre o búscalo en Clientes.`
          : 'No entendí de qué cliente se trata. Dilo con su nombre, por ejemplo: «¿Cuánto debe Carlos López?»',
      }
  }
}

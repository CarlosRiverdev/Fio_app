import { Sparkles } from 'lucide-react'
import { VOICE_AI_FILLED_LABEL } from '@fio/shared'

/** Etiqueta para campos prellenados por el asistente de voz (RF-05.3). */
export function AiFilledBadge({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <span className="ml-2 inline-flex h-5 items-center gap-1 rounded-full bg-violet-50 px-2 align-middle text-[0.7rem] font-semibold text-violet-700">
      <Sparkles className="size-3" aria-hidden="true" /> {VOICE_AI_FILLED_LABEL}
    </span>
  )
}

import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { UpdateBusinessSchema, type BusinessProfile, type UpdateBusinessInput } from '@fio/shared'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'

/** PATCH /api/business parcial: valida con el schema compartido, actualiza el contexto y avisa. */
export function useBusinessPatch() {
  const { setBusiness } = useAuth()
  const [saving, setSaving] = useState(false)

  const save = useCallback(
    async (patch: UpdateBusinessInput, successMessage = 'Cambios guardados'): Promise<BusinessProfile | null> => {
      const parsed = UpdateBusinessSchema.safeParse(patch)
      if (!parsed.success) {
        toast.error(parsed.error.issues[0]?.message ?? 'Revisa los datos')
        return null
      }
      setSaving(true)
      try {
        const updated = await api.patch<BusinessProfile>('/business', parsed.data)
        setBusiness(updated)
        toast.success(successMessage)
        return updated
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar. Intenta de nuevo.')
        return null
      } finally {
        setSaving(false)
      }
    },
    [setBusiness],
  )
  return { save, saving }
}

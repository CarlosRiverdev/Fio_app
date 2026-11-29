import { useCallback, useEffect, useState } from 'react'
import type { ClientStatement } from '@fio/shared'
import { api, ApiError } from '@/lib/api-client'

const errorText = (e: unknown) =>
  e instanceof ApiError && e.status === 404 ? 'Cliente no encontrado' : 'No se pudo cargar el cliente.'

/** Estado de cuenta de un cliente (detalle y "Registrar Pago"). `reload` tras cada movimiento. */
export function useClientStatement(id: string | undefined) {
  const [data, setData] = useState<ClientStatement | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    api
      .get<ClientStatement>(`/clients/${id}`)
      .then((r) => {
        if (cancelled) return
        setData(r)
        setError(null)
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e))
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const reload = useCallback(async () => {
    if (!id) return
    try {
      setData(await api.get<ClientStatement>(`/clients/${id}`))
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
  }, [id])

  return { data, error, reload }
}

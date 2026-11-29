import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** "Volver": regresa en el historial si se llegó navegando; si se abrió directo (deep link), va a `fallback`. */
export function useBack(fallback = '/') {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    if (location.key !== 'default') navigate(-1)
    else navigate(fallback, { replace: true })
  }, [fallback, location.key, navigate])
}

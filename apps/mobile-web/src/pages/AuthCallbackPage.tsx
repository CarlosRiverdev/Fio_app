import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/auth/auth-context'
import { AUTH_ERROR_MESSAGES, exchangeCode } from '@/auth/google-login'
import { FullScreenLoader } from '@/auth/guards'

/**
 * /auth/callback?code=<oneTimeCode> (web). Lo primero es borrar el código de la
 * barra y del historial (replaceState); luego se canjea por POST.
 */
export function AuthCallbackPage() {
  const { applySession } = useAuth()
  const navigate = useNavigate()
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const error = params.get('error')
    window.history.replaceState(null, '', '/auth/callback')

    if (error || !code) {
      toast.error(AUTH_ERROR_MESSAGES[error ?? ''] ?? 'No se pudo iniciar sesión.')
      navigate('/login', { replace: true })
      return
    }
    exchangeCode(code)
      .then((session) => {
        applySession(session)
        navigate(session.needsOnboarding ? '/onboarding' : '/', { replace: true })
      })
      .catch(() => {
        toast.error('El enlace de acceso expiró. Vuelve a intentarlo.')
        navigate('/login', { replace: true })
      })
  }, [applySession, navigate])

  return <FullScreenLoader />
}

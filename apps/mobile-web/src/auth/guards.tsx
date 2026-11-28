import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './auth-context'

function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background" role="status" aria-label="Cargando">
      <span className="size-8 animate-spin rounded-full border-3 border-primary/20 border-t-primary" />
    </div>
  )
}

/** CA-01/CA-02: sin sesión -> /login; sin negocio -> /onboarding. */
export function RequireBusiness({ children }: { children: ReactNode }) {
  const { status, needsOnboarding } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullScreenLoader />
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (needsOnboarding) return <Navigate to="/onboarding" replace />
  return children
}

/** CA-02: /onboarding sólo para usuarios autenticados SIN negocio. */
export function RequireOnboarding({ children }: { children: ReactNode }) {
  const { status, needsOnboarding } = useAuth()
  if (status === 'loading') return <FullScreenLoader />
  if (status === 'anonymous') return <Navigate to="/login" replace />
  if (!needsOnboarding) return <Navigate to="/" replace />
  return children
}

/** /login: si ya hay sesión, salta al destino correspondiente. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { status, needsOnboarding } = useAuth()
  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated') return <Navigate to={needsOnboarding ? '/onboarding' : '/'} replace />
  return children
}

export { FullScreenLoader }

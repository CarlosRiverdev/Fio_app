import { createContext, useContext } from 'react'
import type { AuthSessionResponse, BusinessProfile, PublicUser } from '@fio/shared'

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated'

export interface AuthContextValue {
  status: AuthStatus
  user: PublicUser | null
  business: BusinessProfile | null
  needsOnboarding: boolean
  /** Guarda tokens + perfil tras exchange-code, dev-login u onboarding. */
  applySession: (session: AuthSessionResponse) => void
  setBusiness: (business: BusinessProfile) => void
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}

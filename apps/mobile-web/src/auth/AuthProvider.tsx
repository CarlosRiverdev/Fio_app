import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthMeResponse, AuthSessionResponse, BusinessProfile, PublicUser } from '@fio/shared'
import { api, ApiError, onSessionEvent, refreshSession } from '@/lib/api-client'
import { readTokenBusinessId, sessionStore } from '@/lib/session-store'
import { AuthContext, type AuthStatus } from './auth-context'

interface State {
  status: AuthStatus
  user: PublicUser | null
  business: BusinessProfile | null
  needsOnboarding: boolean
}

const ANONYMOUS: State = { status: 'anonymous', user: null, business: null, needsOnboarding: false }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() =>
    sessionStore.get() ? { ...ANONYMOUS, status: 'loading' } : ANONYMOUS,
  )

  const applyMe = useCallback((me: AuthMeResponse) => {
    setState({ status: 'authenticated', user: me.user, business: me.business, needsOnboarding: me.needsOnboarding })
  }, [])

  // Arranque: valida la sesión guardada contra GET /auth/me (refresca si hace falta).
  useEffect(() => {
    if (!sessionStore.get()) return
    let cancelled = false
    ;(async () => {
      try {
        let me = await api.get<AuthMeResponse>('/auth/me')
        // Onboarding completado en otro dispositivo: el access token aún no trae businessId.
        const tokenBiz = readTokenBusinessId(sessionStore.get()?.accessToken ?? '')
        if (me.user.businessId !== (tokenBiz ?? null) && (await refreshSession())) {
          me = await api.get<AuthMeResponse>('/auth/me')
        }
        if (!cancelled) applyMe(me)
      } catch (e) {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 401) {
          sessionStore.clear()
          setState(ANONYMOUS)
        } else {
          // Sin red: mantener la sesión y reintentar en el próximo arranque.
          setState((s) => ({ ...s, status: sessionStore.get() ? 'authenticated' : 'anonymous' }))
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [applyMe])

  useEffect(() => {
    const offExpired = onSessionEvent('expired', () => setState(ANONYMOUS))
    const offOnboarding = onSessionEvent('onboarding-required', () =>
      setState((s) => ({ ...s, needsOnboarding: true, business: null })),
    )
    const offStore = sessionStore.subscribe((tokens) => {
      if (!tokens) setState(ANONYMOUS)
    })
    return () => {
      offExpired()
      offOnboarding()
      offStore()
    }
  }, [])

  const applySession = useCallback(
    (session: AuthSessionResponse) => {
      sessionStore.set({ accessToken: session.accessToken, refreshToken: session.refreshToken })
      applyMe(session)
    },
    [applyMe],
  )

  const setBusiness = useCallback((business: BusinessProfile) => {
    setState((s) => ({ ...s, business }))
  }, [])

  const logout = useCallback(async () => {
    const tokens = sessionStore.get()
    sessionStore.clear()
    setState(ANONYMOUS)
    if (tokens) {
      // Best-effort: revocar en el servidor (no bloquea la salida si no hay red).
      await api.post('/auth/logout', { refreshToken: tokens.refreshToken }, { auth: false }).catch(() => undefined)
    }
  }, [])

  const value = useMemo(
    () => ({ ...state, applySession, setBusiness, logout }),
    [state, applySession, setBusiness, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

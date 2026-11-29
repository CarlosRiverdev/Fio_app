/**
 * Persistencia de tokens. localStorage del WebView (Capacitor) / navegador.
 * Los JWT jamás se ponen en la URL: llegan por POST /auth/exchange-code.
 */
export interface StoredTokens {
  accessToken: string
  refreshToken: string
}

const KEY = 'fio.session.v1'

type Listener = (tokens: StoredTokens | null) => void
const listeners = new Set<Listener>()

export const sessionStore = {
  get(): StoredTokens | null {
    try {
      const raw = localStorage.getItem(KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<StoredTokens>
      return parsed.accessToken && parsed.refreshToken
        ? { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken }
        : null
    } catch {
      return null
    }
  },
  set(tokens: StoredTokens): void {
    localStorage.setItem(KEY, JSON.stringify(tokens))
    listeners.forEach((l) => l(tokens))
  },
  clear(): void {
    localStorage.removeItem(KEY)
    listeners.forEach((l) => l(null))
  },
  subscribe(l: Listener): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

/** Lee el `businessId` del access token sin verificarlo (sólo para UX). */
export function readTokenBusinessId(accessToken: string): string | null | undefined {
  try {
    const payload = accessToken.split('.')[1]
    if (!payload) return undefined
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    return (JSON.parse(json) as { businessId?: string | null }).businessId
  } catch {
    return undefined
  }
}

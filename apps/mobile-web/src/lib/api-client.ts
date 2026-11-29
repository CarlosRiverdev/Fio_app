import type { AuthSessionResponse } from '@fio/shared'
import { env } from '@/lib/env'
import { sessionStore } from '@/lib/session-store'

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  /** Mensajes de validación del backend (400). */
  readonly details: string[]

  constructor(status: number, message: string, details: string[] = [], code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.code = code
  }
}

/** Eventos de sesión que la UI escucha para redirigir. */
export type SessionEvent = 'expired' | 'onboarding-required'
const sessionEvents = new EventTarget()
export function onSessionEvent(type: SessionEvent, cb: () => void): () => void {
  sessionEvents.addEventListener(type, cb)
  return () => sessionEvents.removeEventListener(type, cb)
}
const emit = (type: SessionEvent) => sessionEvents.dispatchEvent(new Event(type))

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  /** false = no inyecta Bearer ni intenta refresh (endpoints públicos de auth). */
  auth?: boolean
  signal?: AbortSignal
  /** true = devuelve el Response crudo (descargas binarias). */
  raw?: boolean
}

/**
 * Lock de refresh: todas las peticiones que reciban 401 a la vez esperan la
 * MISMA promesa, así el refresh token se rota una sola vez.
 */
let refreshInFlight: Promise<boolean> | null = null

export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= doRefresh().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

async function doRefresh(): Promise<boolean> {
  const tokens = sessionStore.get()
  if (!tokens) return false
  try {
    const res = await fetch(`${env.apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    })
    if (!res.ok) {
      // Sólo un rechazo explícito invalida la sesión; un error de red no.
      if (res.status === 401 || res.status === 400 || res.status === 403) {
        sessionStore.clear()
        emit('expired')
      }
      return false
    }
    const session = (await res.json()) as AuthSessionResponse
    sessionStore.set({ accessToken: session.accessToken, refreshToken: session.refreshToken })
    return true
  } catch {
    return false
  }
}

async function send(path: string, opts: RequestOptions, accessToken?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return fetch(`${env.apiUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: opts.signal,
  })
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: { message?: string | string[]; code?: string } = {}
  try {
    body = await res.json()
  } catch {
    /* respuesta sin JSON */
  }
  const details = Array.isArray(body.message) ? body.message : []
  const message =
    typeof body.message === 'string'
      ? body.message
      : details[0]?.replace(/^[^:]+:\s*/, '') ?? 'Ocurrió un error, intenta de nuevo'
  return new ApiError(res.status, message, details, body.code)
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const useAuth = opts.auth !== false
  let res: Response
  try {
    const token = useAuth ? sessionStore.get()?.accessToken : undefined
    res = await send(path, opts, token)

    if (res.status === 401 && useAuth && token) {
      // Si otra petición ya rotó el token mientras ésta volaba, basta reintentar.
      const current = sessionStore.get()?.accessToken
      const refreshed = current && current !== token ? true : await refreshSession()
      if (!refreshed) throw new ApiError(401, 'Tu sesión expiró, vuelve a ingresar')
      res = await send(path, opts, sessionStore.get()?.accessToken)
    }
  } catch (e) {
    if (e instanceof ApiError || (e instanceof DOMException && e.name === 'AbortError')) throw e
    throw new ApiError(0, 'Sin conexión con el servidor')
  }

  if (!res.ok) {
    const err = await toApiError(res)
    if (err.status === 403 && err.code === 'ONBOARDING_REQUIRED') emit('onboarding-required')
    throw err
  }
  if (opts.raw) return res as T
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'method' | 'body'>) => apiRequest<T>(path, { ...opts, method: 'GET' }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'PATCH', body }),
  delete: <T = void>(path: string, opts?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'DELETE' }),
}

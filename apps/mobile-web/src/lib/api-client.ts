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

/**
 * Tope por petición. Generoso a propósito: Render (plan free) tarda ~30-60 s en
 * despertar y Neon unos segundos más. Sin tope, una respuesta perdida dejaba la
 * pantalla cargando para siempre.
 */
export const DEFAULT_TIMEOUT_MS = 60_000

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  /** false = no inyecta Bearer ni intenta refresh (endpoints públicos de auth). */
  auth?: boolean
  signal?: AbortSignal
  /** true = devuelve el Response crudo (descargas binarias). */
  raw?: boolean
  /** Tope hasta recibir la respuesta (cabeceras). Por defecto DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number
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
    const res = await fetchWithTimeout(
      `${env.apiUrl}/auth/refresh`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) },
      DEFAULT_TIMEOUT_MS,
    )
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

/** Timeout propio: se distingue de una cancelación hecha por quien llama. */
class RequestTimeout extends Error {}

/** fetch con timeout que respeta también la señal de cancelación de quien llama. */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, outer?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeoutMs)
  const onOuterAbort = () => ctrl.abort()
  if (outer?.aborted) ctrl.abort()
  else outer?.addEventListener('abort', onOuterAbort, { once: true })
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if (timedOut) throw new RequestTimeout()
    throw e
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onOuterAbort)
  }
}

async function send(path: string, opts: RequestOptions, accessToken?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return fetchWithTimeout(
    `${env.apiUrl}${path}`,
    { method: opts.method ?? 'GET', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) },
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    opts.signal,
  )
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
    // Un timeout NO es "sesión inválida": no se toca el almacenamiento de tokens.
    if (e instanceof RequestTimeout) throw new ApiError(0, 'El servidor tardó demasiado en responder. Intenta de nuevo.', [], 'TIMEOUT')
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

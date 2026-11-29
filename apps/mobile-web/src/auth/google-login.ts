import { App, type URLOpenListenerEvent } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ANDROID_AUTH_CALLBACK_URL, type AuthSessionResponse } from '@fio/shared'
import { api } from '@/lib/api-client'
import { env } from '@/lib/env'

export const isNative = () => Capacitor.isNativePlatform()

/**
 * Web: navegación top-level a la API (que redirige a Google).
 * Android: Custom Tabs (@capacitor/browser); vuelve por el deep link fioapp://auth/callback.
 */
export async function startGoogleLogin(): Promise<void> {
  const platform = isNative() ? 'android' : 'web'
  const url = `${env.apiUrl}/auth/google?platform=${platform}`
  if (platform === 'android') await Browser.open({ url, presentationStyle: 'popover' })
  else window.location.assign(url)
}

/** Códigos ya canjeados en esta ejecución (StrictMode monta efectos dos veces). */
const consumed = new Map<string, Promise<AuthSessionResponse>>()

export function exchangeCode(code: string): Promise<AuthSessionResponse> {
  let p = consumed.get(code)
  if (!p) {
    p = api.post<AuthSessionResponse>('/auth/exchange-code', { code }, { auth: false })
    consumed.set(code, p)
  }
  return p
}

export type CallbackParams = { code: string | null; error: string | null }

export function parseCallbackUrl(url: string): CallbackParams | null {
  if (!url.startsWith(ANDROID_AUTH_CALLBACK_URL)) return null
  const query = url.slice(url.indexOf('?') + 1)
  const params = new URLSearchParams(url.includes('?') ? query : '')
  return { code: params.get('code'), error: params.get('error') }
}

/** Escucha el deep link de Android. Devuelve la función para desuscribirse. */
export function listenAndroidAuthCallback(onCallback: (p: CallbackParams) => void): () => void {
  if (!isNative()) return () => undefined
  const handle = (url: string | undefined) => {
    const parsed = url ? parseCallbackUrl(url) : null
    if (!parsed) return
    void Browser.close().catch(() => undefined)
    onCallback(parsed)
  }
  const sub = App.addListener('appUrlOpen', (e: URLOpenListenerEvent) => handle(e.url))
  // Arranque en frío lanzado por el propio deep link.
  void App.getLaunchUrl().then((r) => handle(r?.url)).catch(() => undefined)
  return () => {
    void sub.then((s) => s.remove())
  }
}

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Cancelaste el inicio con Google.',
  account_rejected: 'No pudimos usar esa cuenta de Google. Prueba con otra.',
  google_error: 'Google no respondió. Intenta de nuevo.',
}

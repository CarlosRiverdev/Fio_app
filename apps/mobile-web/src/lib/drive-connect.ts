import { App, type URLOpenListenerEvent } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ANDROID_BACKUP_CALLBACK_URL } from '@fio/shared'

/** Web: navegación top-level al consentimiento. Android: Custom Tabs y vuelta por fioapp://backup/callback. */
export async function openDriveConsent(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) await Browser.open({ url, presentationStyle: 'popover' })
  else window.location.assign(url)
}

/** URLs de vuelta ya atendidas (getLaunchUrl y appUrlOpen pueden entregar la misma). */
const handled = new Set<string>()

/**
 * Deep link de vuelta (Android): navega a /settings/backup con los mismos parámetros.
 * También cubre el arranque en frío: si Android mató la app mientras el usuario
 * estaba en el consentimiento de Google, el deep link la relanza y llega por
 * getLaunchUrl() (no por appUrlOpen).
 */
export function listenDriveCallback(navigate: (to: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined
  const handle = (url: string | undefined) => {
    if (!url?.startsWith(ANDROID_BACKUP_CALLBACK_URL) || handled.has(url)) return
    handled.add(url)
    void Browser.close().catch(() => undefined)
    const qs = url.includes('?') ? url.slice(url.indexOf('?')) : ''
    navigate(`/settings/backup${qs}`)
  }
  const sub = App.addListener('appUrlOpen', (e: URLOpenListenerEvent) => handle(e.url))
  void App.getLaunchUrl()
    .then((r) => handle(r?.url))
    .catch(() => undefined)
  return () => void sub.then((s) => s.remove())
}

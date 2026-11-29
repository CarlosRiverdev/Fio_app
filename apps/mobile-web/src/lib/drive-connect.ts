import { App, type URLOpenListenerEvent } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ANDROID_BACKUP_CALLBACK_URL } from '@fio/shared'

/** Web: navegación top-level al consentimiento. Android: Custom Tabs y vuelta por fioapp://backup/callback. */
export async function openDriveConsent(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) await Browser.open({ url, presentationStyle: 'popover' })
  else window.location.assign(url)
}

/** Deep link de vuelta (Android): navega a /settings/backup con los mismos parámetros. */
export function listenDriveCallback(navigate: (to: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined
  const sub = App.addListener('appUrlOpen', (e: URLOpenListenerEvent) => {
    if (!e.url?.startsWith(ANDROID_BACKUP_CALLBACK_URL)) return
    void Browser.close().catch(() => undefined)
    const qs = e.url.includes('?') ? e.url.slice(e.url.indexOf('?')) : ''
    navigate(`/settings/backup${qs}`)
  })
  return () => void sub.then((s) => s.remove())
}

import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'

/** ID fijo: reprogramar reemplaza la notificación anterior (nunca se acumulan). */
const DAILY_ID = 6001
export const ALERTS_NOTIFICATION_ROUTE = '/alerts'

interface DailyAlertPrefs {
  dailyOverdueAlertEnabled: boolean
  dailyAlertTime: string
}

/**
 * Aviso diario de cuentas vencidas (RF-06.1) con notificaciones LOCALES de
 * Android: no requiere servidor push ni Firebase. Se reprograma cada vez que la
 * app conoce las preferencias o el conteo de alertas. En web no hace nada.
 */
let lastKey: string | null = null

export async function syncDailyAlertNotification(prefs: DailyAlertPrefs, unreadCount?: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  // Sin cambios desde la última programación: no se toca el plugin (Home recarga seguido).
  const key = `${prefs.dailyOverdueAlertEnabled}|${prefs.dailyAlertTime}|${unreadCount ?? ''}`
  if (key === lastKey) return
  lastKey = key
  try {
    await LocalNotifications.cancel({ notifications: [{ id: DAILY_ID }] })
    if (!prefs.dailyOverdueAlertEnabled) return
    const perm = await LocalNotifications.checkPermissions()
    const granted = perm.display === 'granted' || (await LocalNotifications.requestPermissions()).display === 'granted'
    if (!granted) return
    const [hour, minute] = prefs.dailyAlertTime.split(':').map(Number) as [number, number]
    await LocalNotifications.schedule({
      notifications: [
        {
          id: DAILY_ID,
          title: 'Alertas de cobranza',
          body:
            unreadCount && unreadCount > 0
              ? `Tienes ${unreadCount} ${unreadCount === 1 ? 'alerta pendiente' : 'alertas pendientes'}. Toca para cobrar por WhatsApp.`
              : 'Revisa quién vence hoy y quién está atrasado.',
          schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
          extra: { route: ALERTS_NOTIFICATION_ROUTE },
        },
      ],
    })
  } catch {
    lastKey = null
    /* sin permisos o plugin no disponible: la campana in-app sigue funcionando */
  }
}

/** Al tocar la notificación se abre el Centro de Alertas. */
export function listenAlertNotificationTap(navigate: (to: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined
  const handle = LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const route = (e.notification.extra as { route?: string } | undefined)?.route
    if (route) navigate(route)
  })
  return () => void handle.then((h) => h.remove())
}

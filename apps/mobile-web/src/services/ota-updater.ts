/**
 * Actualizaciones OTA self-hosted vía GitHub Releases.
 *
 * Contrato de manifest.json (generado por .github/workflows/release.yml):
 * {
 *   "version": "1.2.3",
 *   "url": "https://github.com/<owner>/<repo>/releases/download/v1.2.3/bundle-v1.2.3.zip",
 *   "checksum": "<sha256 del zip>",
 *   "minNativeVersion": "1.0.0",
 *   "releasedAt": "2026-01-01T00:00:00Z"
 * }
 *
 * Principios:
 *  - Nunca bloquear el arranque: todo es best-effort con timeout y try/catch.
 *  - notifyAppReady() se llama SIEMPRE al iniciar, para que el plugin no
 *    revierta el bundle actual (rollback automático si un bundle falla).
 *  - Se descarga en segundo plano y se aplica con next() (al ir a background
 *    o reiniciar), sin interrumpir al usuario a mitad de una venta.
 */
import { Capacitor } from '@capacitor/core'
import { CapacitorUpdater } from '@capgo/capacitor-updater'
import { env } from '@/lib/env'

export interface OtaManifest {
  version: string
  url: string
  checksum?: string
  minNativeVersion?: string
  releasedAt?: string
}

export type OtaResult =
  | { status: 'skipped'; reason: string }
  | { status: 'up-to-date'; current: string }
  | { status: 'incompatible'; required: string; native: string }
  | { status: 'scheduled'; version: string }
  | { status: 'error'; error: string }

const FETCH_TIMEOUT_MS = 8000
/** Tiempo mínimo en segundo plano antes de activar un bundle OTA descargado. */
const APPLY_AFTER_BACKGROUND_MS = 10 * 60 * 1000
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+].*)?$/

/** Compara semver simple (major.minor.patch). >0 si a>b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map(Number)
  const pb = b.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d
  }
  return 0
}

function isValidManifest(m: unknown): m is OtaManifest {
  if (!m || typeof m !== 'object') return false
  const o = m as Record<string, unknown>
  return (
    typeof o.version === 'string' &&
    SEMVER_RE.test(o.version.replace(/^v/, '')) &&
    typeof o.url === 'string' &&
    o.url.startsWith('https://')
  )
}

async function fetchManifest(url: string): Promise<OtaManifest> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) throw new Error(`manifest HTTP ${res.status}`)
    const data: unknown = await res.json()
    if (!isValidManifest(data)) throw new Error('manifest inválido')
    return data
  } finally {
    clearTimeout(timer)
  }
}

let inFlight: Promise<OtaResult> | null = null

/** Debe llamarse lo antes posible tras montar la app. Nunca lanza. */
export async function markAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await CapacitorUpdater.notifyAppReady()
  } catch (e) {
    console.warn('[ota] notifyAppReady falló', e)
  }
}

/**
 * Consulta el manifest y, si hay una versión más nueva y compatible,
 * la descarga y la deja programada para el próximo arranque/background.
 * Nunca lanza; devuelve un resultado para logging/UI.
 */
export function checkForUpdate(manifestUrl = env.otaManifestUrl): Promise<OtaResult> {
  if (inFlight) return inFlight
  inFlight = run(manifestUrl).finally(() => {
    inFlight = null
  })
  return inFlight
}

async function run(manifestUrl: string): Promise<OtaResult> {
  if (!Capacitor.isNativePlatform()) return { status: 'skipped', reason: 'web' }
  if (!manifestUrl) return { status: 'skipped', reason: 'VITE_OTA_MANIFEST_URL vacío' }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'skipped', reason: 'offline' }
  }

  try {
    const manifest = await fetchManifest(manifestUrl)
    const { bundle, native } = await CapacitorUpdater.current()
    const currentVersion =
      bundle.id === 'builtin' ? env.appVersion : bundle.version || env.appVersion

    if (compareVersions(manifest.version, currentVersion) <= 0) {
      return { status: 'up-to-date', current: currentVersion }
    }
    if (manifest.minNativeVersion && compareVersions(native, manifest.minNativeVersion) < 0) {
      // El bundle requiere un APK más nuevo: el usuario debe actualizar desde la tienda/APK.
      return { status: 'incompatible', required: manifest.minNativeVersion, native }
    }

    // ¿Ya descargado previamente?
    const { bundles } = await CapacitorUpdater.list()
    const existing = bundles.find((b) => b.version === manifest.version && b.status !== 'error')

    const target =
      existing ??
      (await CapacitorUpdater.download({
        url: manifest.url,
        version: manifest.version,
        checksum: manifest.checksum,
      }))

    // Por defecto Capgo activa el bundle "next" en CUANTO la app pasa a segundo
    // plano: abrir el login de Google o el consentimiento de Drive (Custom Tabs)
    // recargaba la WebView a mitad del flujo (la app "se cerraba" y el deep link
    // de vuelta se perdía). Sólo se aplica tras > 10 min fuera de la app.
    await CapacitorUpdater.setMultiDelay({ delayConditions: [{ kind: 'background', value: String(APPLY_AFTER_BACKGROUND_MS) }] })
    await CapacitorUpdater.next({ id: target.id })
    return { status: 'scheduled', version: manifest.version }
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    console.warn('[ota] check falló (se ignora, no bloquea el arranque)', error)
    return { status: 'error', error }
  }
}

/**
 * Inicialización recomendada: marca la app lista y lanza la comprobación
 * en segundo plano, diferida para no competir con el primer render.
 */
export function initOtaUpdater(): void {
  void markAppReady()
  setTimeout(() => {
    void checkForUpdate().then((r) => console.info('[ota]', r))
  }, 3000)
}

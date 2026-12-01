import { normalizeApiBaseUrl } from '@fio/shared'

// `||` (no `??`): en CI una variable no definida llega como cadena vacía.
export const env = {
  /** Siempre ".../api": tolera VITE_API_URL con o sin "/api" (y sin duplicarlo). */
  apiUrl: normalizeApiBaseUrl(import.meta.env.VITE_API_URL || 'http://localhost:3000/api'),
  otaManifestUrl: import.meta.env.VITE_OTA_MANIFEST_URL || '',
  /** Versión del bundle web, inyectada en build (CI usa el tag git). */
  appVersion: import.meta.env.VITE_APP_VERSION || '0.0.0-dev',
  /**
   * Muestra el enlace "Acceso de prueba" (POST /auth/dev-login) en /login.
   * La barrera real es la API: responde 404 en production o sin AUTH_DEV_LOGIN_ENABLED.
   */
  devLogin: import.meta.env.VITE_DEV_LOGIN === 'true',
} as const

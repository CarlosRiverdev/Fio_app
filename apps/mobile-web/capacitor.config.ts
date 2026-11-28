import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.chambas.app',
  appName: 'Fío App',
  webDir: 'dist',
  android: {
    // Permite HTTP sólo en desarrollo (API local). En release usar HTTPS.
    allowMixedContent: false,
  },
  plugins: {
    CapacitorUpdater: {
      // Flujo OTA manual self-hosted (GitHub Releases): la app consulta
      // manifest.json y decide cuándo descargar/aplicar (src/services/ota-updater.ts).
      autoUpdate: false,
      // Si un bundle nuevo no llama notifyAppReady() en este plazo, se revierte.
      appReadyTimeout: 10000,
      resetWhenUpdate: true,
      // Sin telemetría hacia Capgo Cloud (self-hosted).
      statsUrl: '',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_icon_config_sample',
      iconColor: '#059669',
    },
  },
}

export default config

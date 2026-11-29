import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { AppShell } from '@/components/layout/AppShell'
import { AuthProvider } from '@/auth/AuthProvider'
import { useAuth } from '@/auth/auth-context'
import { AUTH_ERROR_MESSAGES, exchangeCode, listenAndroidAuthCallback } from '@/auth/google-login'
import { PublicOnly, RequireBusiness, RequireOnboarding } from '@/auth/guards'
import { onSessionEvent } from '@/lib/api-client'
import { listenDriveCallback } from '@/lib/drive-connect'
import { listenAlertNotificationTap } from '@/lib/local-alerts'
import { AuthCallbackPage } from '@/pages/AuthCallbackPage'
import { LoginPage } from '@/pages/LoginPage'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { ClientDetailPage } from '@/pages/ClientDetailPage'
import { ClientsPage } from '@/pages/ClientsPage'
import { HomePage } from '@/pages/HomePage'
import { AlertsPage } from '@/pages/AlertsPage'
import { BackupPage } from '@/pages/BackupPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { RemindersPage } from '@/pages/RemindersPage'
import { TemplatesSettingsPage } from '@/pages/TemplatesSettingsPage'
import { RegisterPaymentPage } from '@/pages/RegisterPaymentPage'
import { SettingsPage } from '@/pages/SettingsPage'

/** Deep link Android (fioapp://auth/callback) + redirecciones por eventos de sesión. */
function SessionEffects() {
  const { applySession } = useAuth()
  const navigate = useNavigate()

  useEffect(
    () =>
      listenAndroidAuthCallback(({ code, error }) => {
        if (error || !code) {
          toast.error(AUTH_ERROR_MESSAGES[error ?? ''] ?? 'No se pudo iniciar sesión.')
          return
        }
        exchangeCode(code)
          .then((session) => {
            applySession(session)
            navigate(session.needsOnboarding ? '/onboarding' : '/', { replace: true })
          })
          .catch(() => toast.error('El enlace de acceso expiró. Vuelve a intentarlo.'))
      }),
    [applySession, navigate],
  )

  // Tocar el aviso diario (notificación local Android) abre el Centro de Alertas.
  useEffect(() => listenAlertNotificationTap((to) => navigate(to)), [navigate])
  // Vuelta de la conexión con Google Drive (fioapp://backup/callback?connected=1).
  useEffect(() => listenDriveCallback((to) => navigate(to)), [navigate])

  useEffect(() => {
    const offExpired = onSessionEvent('expired', () => {
      toast.error('Tu sesión expiró. Vuelve a ingresar.')
      navigate('/login', { replace: true })
    })
    const offOnboarding = onSessionEvent('onboarding-required', () => navigate('/onboarding', { replace: true }))
    return () => {
      offExpired()
      offOnboarding()
    }
  }, [navigate])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SessionEffects />
        <Routes>
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/onboarding" element={<RequireOnboarding><OnboardingPage /></RequireOnboarding>} />
          <Route element={<RequireBusiness><AppShell /></RequireBusiness>}>
            <Route index element={<HomePage />} />
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          {/* Vistas enfocadas: sin barra inferior. */}
          <Route path="/clients/:id" element={<RequireBusiness><ClientDetailPage /></RequireBusiness>} />
          <Route path="/clients/:id/pay" element={<RequireBusiness><RegisterPaymentPage /></RequireBusiness>} />
          <Route path="/alerts" element={<RequireBusiness><AlertsPage /></RequireBusiness>} />
          <Route path="/reminders" element={<RequireBusiness><RemindersPage /></RequireBusiness>} />
          <Route path="/settings/templates" element={<RequireBusiness><TemplatesSettingsPage /></RequireBusiness>} />
          <Route path="/settings/backup" element={<RequireBusiness><BackupPage /></RequireBusiness>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {/* Debajo del encabezado: no tapa "volver" ni el menú ⋯. */}
        <Toaster richColors position="top-center" mobileOffset={{ top: 'calc(var(--safe-top) + 4rem)' }} offset={{ top: 'calc(var(--safe-top) + 4rem)' }} />
      </AuthProvider>
    </BrowserRouter>
  )
}

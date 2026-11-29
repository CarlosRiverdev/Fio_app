import { useEffect } from 'react'
import { toast } from 'sonner'
import type { BusinessProfile } from '@fio/shared'
import { PageHeader } from '@/components/layout/PageHeader'
import { AlertPreferencesCard } from '@/components/settings/AlertPreferencesCard'
import { DataAccountCard } from '@/components/settings/DataAccountCard'
import { LimitsCard } from '@/components/settings/LimitsCard'
import { ProfileCard } from '@/components/settings/ProfileCard'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { api, ApiError } from '@/lib/api-client'

/**
 * Ajustes (RF-07) fiel a ajustes.jpg: 4 tarjetas — Perfil, Alertas, Límites y
 * Crédito, Datos y Cuenta. Cada edición guarda al instante con PATCH /business.
 */
export function SettingsPage() {
  const { business, setBusiness } = useAuth()

  // Siempre releer del servidor (fuente de verdad).
  useEffect(() => {
    let cancelled = false
    api
      .get<BusinessProfile>('/business')
      .then((b) => !cancelled && setBusiness(b))
      .catch((e) => {
        if (!cancelled && !(e instanceof ApiError && e.status === 403)) toast.error('No se pudo cargar tu negocio.')
      })
    return () => {
      cancelled = true
    }
  }, [setBusiness])

  return (
    <>
      <PageHeader title="Ajustes" subtitle="Configuración de tu negocio" />
      {!business ? (
        <div className="space-y-4 px-4" aria-busy="true">
          <Skeleton className="h-32 rounded-3xl" />
          <Skeleton className="h-80 rounded-3xl" />
          <Skeleton className="h-40 rounded-3xl" />
        </div>
      ) : (
        <div className="space-y-4 px-4 pb-4">
          <ProfileCard business={business} />
          <AlertPreferencesCard key={business.updatedAt} business={business} />
          <LimitsCard business={business} />
          <DataAccountCard />
        </div>
      )}
    </>
  )
}

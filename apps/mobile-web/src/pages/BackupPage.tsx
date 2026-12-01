import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CloudUpload, HardDriveUpload, Loader2, ShieldCheck, Unplug, XCircle } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { BackupErrorCode, type BackupConnectResponse, type BackupLogItem, type BackupStatus } from '@fio/shared'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DetailLayout } from '@/components/layout/DetailLayout'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/auth/auth-context'
import { isNative } from '@/auth/google-login'
import { api, ApiError } from '@/lib/api-client'
import { openDriveConsent } from '@/lib/drive-connect'
import { movementDateTime } from '@/lib/dates'
import { useBack } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const CALLBACK_ERRORS: Record<string, string> = {
  access_denied: 'Cancelaste la conexión con Google Drive.',
  no_refresh_token: 'Google no entregó un permiso permanente. Vuelve a intentarlo.',
  scope_denied: 'Falta el permiso de Google Drive. Vuelve a conectar y deja marcada la casilla de Drive.',
  google_error: 'Google no respondió. Intenta de nuevo.',
}

function formatSize(bytes: number | null): string {
  if (!bytes) return ''
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Respaldo en la nube (RF-07.3): Google Drive con scope drive.file. Vista enfocada. */
export function BackupPage() {
  const back = useBack('/settings')
  const { business } = useAuth()
  const timezone = business?.timezone ?? 'America/La_Paz'
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'connect' | 'run' | null>(null)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)

  const load = useCallback(() => {
    api
      .get<BackupStatus>('/backup/status')
      .then((s) => {
        setStatus(s)
        setError(null)
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No se pudo cargar el estado del respaldo.'))
  }, [])
  useEffect(load, [load])

  // Vuelta del consentimiento de Google (?connected=1 | ?error=...).
  useEffect(() => {
    const connected = params.get('connected')
    const err = params.get('error')
    if (!connected && !err) return
    if (connected) toast.success('¡Google Drive conectado! Ya puedes respaldar tu libreta.')
    else toast.error(CALLBACK_ERRORS[err ?? ''] ?? CALLBACK_ERRORS.google_error)
    setParams({}, { replace: true })
    load()
  }, [params, setParams, load])

  async function connect() {
    if (busy) return
    setBusy('connect')
    try {
      const { url } = await api.get<BackupConnectResponse>(`/backup/google/connect?platform=${isNative() ? 'android' : 'web'}`)
      await openDriveConsent(url)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo iniciar la conexión con Google.')
    } finally {
      setBusy(null)
    }
  }

  async function runBackup() {
    if (busy) return
    setBusy('run')
    try {
      // Snapshot + subida a Drive (+ despertar Render/Neon): más margen que el resto.
      const log = await api.post<BackupLogItem>('/backup/run', undefined, { timeoutMs: 120_000 })
      toast.success(`Respaldo guardado en Drive (${formatSize(log.sizeBytes)})`)
    } catch (e) {
      if (e instanceof ApiError && (e.code === BackupErrorCode.DRIVE_RECONNECT_REQUIRED || e.code === BackupErrorCode.DRIVE_NOT_CONNECTED)) {
        toast.error(e.message, { action: { label: 'Conectar', onClick: () => void connect() } })
      } else {
        toast.error(e instanceof ApiError ? e.message : 'No se pudo respaldar. Intenta de nuevo.')
      }
    } finally {
      setBusy(null)
      load()
    }
  }

  async function disconnect() {
    try {
      setStatus(await api.post<BackupStatus>('/backup/google/disconnect'))
      toast.success('Google Drive desconectado')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo desconectar.')
    }
  }

  const last = status?.lastBackup ?? null
  return (
    <DetailLayout title="Respaldo en la nube" onBack={back}>
      <div className="space-y-4 px-4 pb-8">
        {error && !status ? (
          <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : !status ? (
          <>
            <Skeleton className="h-44 rounded-3xl" />
            <Skeleton className="h-40 rounded-3xl" />
          </>
        ) : (
          <>
            <section aria-labelledby="drive-title" className="rounded-3xl bg-card p-4 shadow-sm ring-1 ring-slate-200/70">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className={cn('flex size-12 shrink-0 items-center justify-center rounded-full', status.connected ? 'bg-accent text-primary' : 'bg-slate-100 text-slate-500')}>
                  <HardDriveUpload className="size-6" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 id="drive-title" className="text-[1.05rem] font-semibold text-slate-900">
                    Google Drive
                  </h2>
                  <p className={cn('flex items-center gap-1.5 text-[0.88rem]', status.connected ? 'text-emerald-700' : 'text-slate-500')}>
                    <span className={cn('size-2 rounded-full', status.connected ? 'bg-emerald-500' : 'bg-slate-400')} aria-hidden="true" />
                    <span className="truncate">{status.connected ? `Conectado${status.googleEmail ? ` · ${status.googleEmail}` : ''}` : 'No conectado'}</span>
                  </p>
                </div>
              </div>

              <p className="mt-3 flex items-start gap-2 rounded-2xl bg-muted/70 px-3 py-2.5 text-[0.85rem] text-slate-600">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                Fío App sólo puede ver los archivos que ella misma crea en tu Drive (carpeta «Fio App Backups»).
              </p>

              <div className="mt-3 rounded-2xl ring-1 ring-slate-200 px-3 py-2.5">
                <p className="text-[0.8rem] text-slate-500">Último respaldo</p>
                {last ? (
                  <p className={cn('flex items-center gap-1.5 text-[0.95rem] font-medium', last.status === 'SUCCESS' ? 'text-slate-900' : 'text-red-700')}>
                    {last.status === 'SUCCESS' ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" /> : <XCircle className="size-4" aria-hidden="true" />}
                    {movementDateTime(last.createdAt, timezone).date}, {movementDateTime(last.createdAt, timezone).time}
                    {last.status === 'FAILED' ? ' · falló' : ''}
                  </p>
                ) : (
                  <p className="text-[0.95rem] font-medium text-slate-700">Aún no has respaldado tu libreta</p>
                )}
              </div>

              <div className="mt-4 space-y-2.5">
                {status.connected ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void runBackup()}
                      disabled={busy !== null}
                      aria-busy={busy === 'run'}
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[1.05rem] font-semibold text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-60"
                    >
                      {busy === 'run' ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <CloudUpload className="size-5" aria-hidden="true" />}
                      {busy === 'run' ? 'Respaldando…' : 'Respaldar ahora'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(true)}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[0.95rem] font-semibold text-red-600 hover:bg-red-50"
                    >
                      <Unplug className="size-4" aria-hidden="true" /> Desconectar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connect()}
                    disabled={busy !== null}
                    aria-busy={busy === 'connect'}
                    className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[1.05rem] font-semibold text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-60"
                  >
                    {busy === 'connect' ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <HardDriveUpload className="size-5" aria-hidden="true" />}
                    Conectar Google Drive
                  </button>
                )}
              </div>
            </section>

            <section aria-labelledby="history-title" className="rounded-3xl bg-card px-4 pt-4 pb-2 shadow-sm ring-1 ring-slate-200/70">
              <h2 id="history-title" className="text-[1.05rem] font-semibold text-slate-900">
                Historial
              </h2>
              {status.logs.length === 0 ? (
                <p className="py-4 text-center text-[0.92rem] text-slate-500">Todavía no hay respaldos.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {status.logs.map((l) => {
                    const { date, time } = movementDateTime(l.createdAt, timezone)
                    return (
                      <li key={l.id} className="flex min-h-14 items-center gap-3 py-2.5">
                        {l.status === 'SUCCESS' ? (
                          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-label="Exitoso" />
                        ) : (
                          <XCircle className="size-5 shrink-0 text-red-600" aria-label="Fallido" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[0.92rem] font-medium text-slate-900">{l.fileName ?? 'Respaldo'}</p>
                          <p className="truncate text-[0.8rem] text-slate-500">
                            {date}, {time}
                            {l.status === 'FAILED' && l.errorMessage ? ` · ${l.errorMessage}` : ''}
                          </p>
                        </div>
                        {l.sizeBytes ? <span className="money shrink-0 text-[0.8rem] text-slate-500">{formatSize(l.sizeBytes)}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="¿Desconectar Google Drive?"
        description="Los respaldos ya guardados seguirán en tu Drive, pero no se harán nuevos hasta que vuelvas a conectar."
        confirmLabel="Desconectar"
        onConfirm={disconnect}
      />
    </DetailLayout>
  )
}

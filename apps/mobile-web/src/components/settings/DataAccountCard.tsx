import { useState } from 'react'
import { Cloud, FileSpreadsheet, FileText, Loader2, LogOut, Upload } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { BottomSheet, BottomSheetBody } from '@/components/ledger/BottomSheet'
import { useAuth } from '@/auth/auth-context'
import { ApiError } from '@/lib/api-client'
import { downloadFromApi } from '@/lib/download'
import { SettingsCard, SettingsRowButton, SettingsRowLink } from './settings-ui'

/** Tarjeta 4 de ajustes.jpg: exportar, respaldo en la nube y cerrar sesión. */
export function DataAccountCard() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [exportOpen, setExportOpen] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  return (
    <SettingsCard icon={Cloud} title="Datos y Cuenta" subtitle="Gestiona tu información">
      <SettingsRowButton icon={Upload} label="Exportar libreta (Excel / PDF)" onClick={() => setExportOpen(true)} />
      <SettingsRowLink icon={Cloud} label="Respaldo en la nube" to="/settings/backup" />
      <SettingsRowButton icon={LogOut} label="Cerrar sesión" tone="danger" onClick={() => setConfirmLogout(true)} />

      <BottomSheet open={exportOpen} onOpenChange={setExportOpen} title="Exportar libreta" description="Todos tus clientes activos con saldos y vencimientos">
        <BottomSheetBody>
          <ExportButtons />
        </BottomSheetBody>
      </BottomSheet>
      <ConfirmDialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        title="¿Cerrar sesión?"
        description="Tus datos quedan guardados en la nube. Podrás volver a entrar con tu cuenta de Google."
        confirmLabel="Cerrar sesión"
        onConfirm={async () => {
          await logout()
          navigate('/login', { replace: true })
        }}
      />
    </SettingsCard>
  )
}

function ExportButtons() {
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null)
  async function run(kind: 'csv' | 'pdf') {
    if (busy) return
    setBusy(kind)
    try {
      const name = await downloadFromApi(`/export/${kind}`, `libreta-fio.${kind}`)
      toast.success(`Descargado: ${name}`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo generar el archivo. Intenta de nuevo.')
    } finally {
      setBusy(null)
    }
  }
  const btn = 'flex min-h-16 w-full items-center gap-3.5 rounded-2xl px-4 text-left transition active:scale-[0.99] disabled:opacity-60'
  return (
    <div className="space-y-3 pt-1 pb-[calc(0.5rem+var(--safe-bottom))]">
      <button type="button" onClick={() => void run('csv')} disabled={busy !== null} aria-busy={busy === 'csv'} className={`${btn} bg-primary text-primary-foreground shadow-md shadow-primary/25`}>
        {busy === 'csv' ? <Loader2 className="size-7 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="size-7" strokeWidth={1.75} aria-hidden="true" />}
        <span className="min-w-0">
          <span className="block text-[1.02rem] font-semibold">Descargar Excel (CSV)</span>
          <span className="block text-[0.82rem] opacity-90">Para abrir en Excel o Google Sheets</span>
        </span>
      </button>
      <button type="button" onClick={() => void run('pdf')} disabled={busy !== null} aria-busy={busy === 'pdf'} className={`${btn} border-2 border-slate-300 bg-card text-slate-900`}>
        {busy === 'pdf' ? <Loader2 className="size-7 animate-spin text-red-600" aria-hidden="true" /> : <FileText className="size-7 text-red-600" strokeWidth={1.75} aria-hidden="true" />}
        <span className="min-w-0">
          <span className="block text-[1.02rem] font-semibold">Descargar PDF</span>
          <span className="block text-[0.82rem] text-slate-500">Resumen y clientes con deuda, listo para imprimir</span>
        </span>
      </button>
    </div>
  )
}

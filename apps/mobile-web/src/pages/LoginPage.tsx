import { useState } from 'react'
import { Bell, FilePlus2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AuthSessionResponse } from '@fio/shared'
import { AppIcon } from '@/components/brand/AppIcon'
import { GoogleLogo } from '@/components/brand/GoogleLogo'
import { LegalDialog, type LegalDoc } from '@/components/brand/LegalDialog'
import { WhatsAppIcon } from '@/components/brand/WhatsAppIcon'
import { useAuth } from '@/auth/auth-context'
import { startGoogleLogin } from '@/auth/google-login'
import { api, ApiError } from '@/lib/api-client'
import { env } from '@/lib/env'

const BENEFITS = [
  { icon: FilePlus2, label: 'Registra fíos\nen segundos' },
  { icon: Bell, label: 'Alertas antes\nde vencer' },
  { icon: WhatsAppIcon, label: 'Recordatorios\npor WhatsApp' },
] as const

export function LoginPage() {
  const { applySession } = useAuth()
  const [loading, setLoading] = useState(false)
  const [legal, setLegal] = useState<LegalDoc | null>(null)

  async function handleGoogle() {
    if (loading) return // bloqueo anti doble clic
    setLoading(true)
    try {
      await startGoogleLogin()
      // En Android el Custom Tab queda abierto: liberar el botón por si el usuario lo cierra.
      setTimeout(() => setLoading(false), 4000)
    } catch {
      setLoading(false)
      toast.error('No pudimos abrir Google. Revisa tu conexión.')
    }
  }

  async function handleDevLogin() {
    if (loading) return
    setLoading(true)
    try {
      applySession(await api.post<AuthSessionResponse>('/auth/dev-login', {}, { auth: false }))
    } catch (e) {
      toast.error(e instanceof ApiError && e.status === 404 ? 'Acceso de prueba desactivado en la API' : 'No se pudo ingresar')
      setLoading(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-safe pb-safe">
      <div className="flex flex-1 flex-col items-center pt-[9dvh]">
        <AppIcon />
        <h1 className="mt-7 text-center text-[2.1rem] leading-tight font-bold tracking-tight text-slate-900">
          Control de Fíos
        </h1>
        <p className="mt-2 max-w-[19rem] text-center text-[1.05rem] leading-snug text-slate-500">
          Anota créditos, cobra fácil y no pierdas ni un centavo.
        </p>

        <section
          aria-label="Beneficios"
          className="mt-9 grid w-full grid-cols-3 gap-1 rounded-3xl bg-card px-2 py-6 shadow-sm ring-1 ring-slate-200/70"
        >
          {BENEFITS.map(({ icon: Icon, label }) => (
            <div key={label} className="flex flex-col items-center gap-3 text-center">
              <span className="flex size-14 items-center justify-center rounded-full bg-accent">
                <Icon className="size-7 text-primary" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="text-[0.85rem] leading-tight whitespace-pre-line text-slate-700">{label}</span>
            </div>
          ))}
        </section>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={loading}
          aria-busy={loading}
          className="mt-7 flex h-14 w-full items-center justify-center gap-3 rounded-2xl bg-card text-[1.05rem] font-semibold text-slate-900 shadow-md shadow-slate-900/5 ring-1 ring-slate-200 transition hover:shadow-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.99] disabled:opacity-70"
        >
          {loading ? (
            <Loader2 className="size-6 animate-spin text-slate-500" aria-hidden="true" />
          ) : (
            <GoogleLogo className="size-6" />
          )}
          {loading ? 'Conectando…' : 'Continuar con Google'}
        </button>
        <p className="mt-4 text-center text-sm text-slate-500">Acceso rápido y seguro sin crear contraseñas.</p>

        {env.devLogin ? (
          <button
            type="button"
            onClick={handleDevLogin}
            disabled={loading}
            className="mt-2 min-h-11 px-3 text-xs text-slate-400 underline underline-offset-2"
          >
            Acceso de prueba (dev)
          </button>
        ) : null}
      </div>

      <footer className="pt-8 pb-6 text-center text-sm leading-relaxed text-slate-500">
        Al continuar, aceptas nuestros
        <br />
        <button type="button" onClick={() => setLegal('terms')} className="inline-flex min-h-11 items-center font-medium text-primary">
          Términos de Servicio
        </button>{' '}
        y{' '}
        <button type="button" onClick={() => setLegal('privacy')} className="inline-flex min-h-11 items-center font-medium text-primary">
          Política de Privacidad
        </button>
        .
      </footer>
      <LegalDialog doc={legal} onOpenChange={(open) => !open && setLegal(null)} />
    </main>
  )
}

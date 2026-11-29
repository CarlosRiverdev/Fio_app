import { BarChart3, BookOpen, House, Mic, Settings, type LucideIcon } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useVoiceActions } from '@/components/voice/voice-actions-context'
import { VoiceActionsProvider } from '@/components/voice/VoiceActionsProvider'
import { cn } from '@/lib/utils'

interface Tab {
  to: string
  label: string
  icon: LucideIcon
}

const LEFT: Tab[] = [
  { to: '/', label: 'Inicio', icon: House },
  { to: '/clients', label: 'Libreta', icon: BookOpen },
]
const RIGHT: Tab[] = [
  { to: '/reports', label: 'Reportes', icon: BarChart3 },
  { to: '/settings', label: 'Ajustes', icon: Settings },
]

function TabLink({ to, label, icon: Icon }: Tab) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        cn(
          'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[0.72rem] font-medium transition focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
          isActive ? 'text-primary' : 'text-slate-500 hover:text-slate-700',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className="size-6" strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </>
      )}
    </NavLink>
  )
}

/** Shell móvil: contenido + barra inferior fija con botón central de voz (RF-05.1). */
export function AppShell() {
  return (
    <VoiceActionsProvider>
      <ShellLayout />
    </VoiceActionsProvider>
  )
}

function ShellLayout() {
  const { openVoice } = useVoiceActions()
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <div className="flex-1 pb-[calc(5.5rem+var(--safe-bottom))]">
        <Outlet />
      </div>

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-card/95 pb-safe backdrop-blur supports-backdrop-filter:bg-card/85"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
          {LEFT.map((t) => (
            <TabLink key={t.to} {...t} />
          ))}
          <div className="flex justify-center">
            <button
              type="button"
              aria-label="Dictar con voz"
              onClick={openVoice}
              className="-mt-8 flex size-16 items-center justify-center rounded-full bg-[#059669] text-white shadow-lg ring-4 shadow-primary/40 ring-background transition hover:bg-[#047857] focus-visible:ring-primary/40 focus-visible:outline-none active:scale-95"
            >
              <Mic className="size-7" strokeWidth={2} />
            </button>
          </div>
          {RIGHT.map((t) => (
            <TabLink key={t.to} {...t} />
          ))}
        </div>
      </nav>
    </div>
  )
}

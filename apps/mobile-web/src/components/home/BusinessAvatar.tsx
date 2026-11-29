import { initials } from '@/lib/client-display'

/** Logo del negocio (data URL de Ajustes) o sus iniciales. */
export function BusinessAvatar({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return logoUrl ? (
    <img src={logoUrl} alt="" className="size-12 shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm" />
  ) : (
    <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent text-base font-bold text-primary ring-2 ring-white shadow-sm">
      {initials(name)}
    </span>
  )
}

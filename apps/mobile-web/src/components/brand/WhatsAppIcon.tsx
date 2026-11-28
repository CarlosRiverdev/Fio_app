import type { SVGProps } from 'react'

/** Contorno de WhatsApp (lucide no lo incluye); hereda `currentColor`. */
export function WhatsAppIcon({ strokeWidth = 1.75, ...props }: SVGProps<SVGSVGElement> & { strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M3.5 20.5l1.3-4.1A8.6 8.6 0 1 1 8 19.4z" />
      <path d="M9 8.6c.2-.5.6-.6.9-.6h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.7l-.5.6c.6 1.2 1.6 2.1 2.8 2.7l.6-.6c.2-.2.4-.2.7-.1l1.6.7c.3.1.4.3.4.5v.5c0 .4-.2.8-.6.9-1 .4-2.4.2-4.2-1.1-1.6-1.2-2.8-2.9-3.2-4.2-.2-.7-.2-1.3-.1-1.6z" />
    </svg>
  )
}

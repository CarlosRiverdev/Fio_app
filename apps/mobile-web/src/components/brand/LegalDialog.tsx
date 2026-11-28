import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export type LegalDoc = 'terms' | 'privacy'

const DOCS: Record<LegalDoc, { title: string; body: string[] }> = {
  terms: {
    title: 'Términos de Servicio',
    body: [
      'Control de Fíos te ayuda a anotar los créditos ("fíos") que das en tu negocio y a cobrarlos a tiempo.',
      'Eres responsable de la información que registras sobre tus clientes y de contar con su consentimiento para contactarlos por WhatsApp.',
      'El servicio se ofrece "tal cual". Podemos actualizar estas condiciones; te avisaremos dentro de la app.',
    ],
  },
  privacy: {
    title: 'Política de Privacidad',
    body: [
      'Usamos tu cuenta de Google sólo para identificarte (nombre, correo y foto). No accedemos a tus correos ni contactos.',
      'Los datos de tu negocio y tus clientes se guardan aislados por negocio y nunca se comparten con terceros.',
      'Los dictados de voz se transcriben en tu teléfono; al servidor sólo llega el texto, nunca el audio.',
      'Puedes pedir la eliminación de tu cuenta y datos en cualquier momento desde Ajustes.',
    ],
  },
}

export function LegalDialog({ doc, onOpenChange }: { doc: LegalDoc | null; onOpenChange: (open: boolean) => void }) {
  const content = doc ? DOCS[doc] : null
  return (
    <Dialog open={doc !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80dvh] overflow-y-auto rounded-2xl p-5">
        {content ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-lg">{content.title}</DialogTitle>
              <DialogDescription>Resumen informativo · Versión 1.0</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-[0.95rem] leading-relaxed text-slate-700">
              {content.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

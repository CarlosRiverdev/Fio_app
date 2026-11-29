import { useRef, useState } from 'react'
import { Camera, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { compressLogo, ImageValidationError } from '@/lib/image'
import { cn } from '@/lib/utils'

interface LogoPickerProps {
  value: string | null
  onChange: (dataUrl: string | null) => void
  label?: string
}

/** Selector circular punteado "Subir foto" con compresión en cliente y preview. */
export function LogoPicker({ value, onChange, label = 'Subir foto' }: LogoPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      onChange(await compressLogo(file))
    } catch (e) {
      const msg = e instanceof ImageValidationError ? e.message : 'No pudimos procesar la imagen.'
      setError(msg)
      toast.error(msg)
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          aria-label={value ? 'Cambiar foto del negocio' : 'Subir foto del negocio'}
          className="flex size-[7.5rem] items-center justify-center rounded-full border-[1.5px] border-dashed border-slate-300 p-1.5 transition focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98]"
        >
          <span
            className={cn(
              'flex size-full flex-col items-center justify-center gap-1 overflow-hidden rounded-full',
              value ? 'bg-muted' : 'bg-accent',
            )}
          >
            {busy ? (
              <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
            ) : value ? (
              <img src={value} alt="Logo del negocio" className="size-full object-cover" />
            ) : (
              <>
                <Camera className="size-8 text-primary" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-sm font-medium text-foreground">{label}</span>
              </>
            )}
          </span>
        </button>
        {value && !busy ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Quitar foto"
            className="absolute -top-0.5 -right-0.5 flex size-11 items-center justify-center rounded-full focus-visible:outline-none"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-card text-slate-600 shadow ring-1 ring-border">
              <X className="size-4" />
            </span>
          </button>
        ) : null}
      </div>
      <span className="mt-1.5 text-sm text-muted-foreground">Opcional</span>
      {error ? (
        <p role="alert" className="mt-1 text-center text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
    </div>
  )
}

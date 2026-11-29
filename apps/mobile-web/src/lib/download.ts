import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { apiRequest } from '@/lib/api-client'

function fileNameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get('Content-Disposition') ?? ''
  return /filename="?([^";]+)"?/i.exec(cd)?.[1] ?? fallback
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * Descarga autenticada (Bearer + refresh automático) de un archivo de la API.
 * Web: <a download> con un object URL. Android: se guarda en caché y se abre
 * el menú "Compartir" (Drive, WhatsApp, Archivos…), porque el WebView no descarga blobs.
 */
export async function downloadFromApi(path: string, fallbackName: string): Promise<string> {
  const res = await apiRequest<Response>(path, { raw: true })
  const name = fileNameFrom(res, fallbackName)
  const blob = await res.blob()

  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({ path: name, data: await blobToBase64(blob), directory: Directory.Cache })
    await Share.share({ title: name, url: uri, dialogTitle: 'Guardar o compartir la libreta' })
    return name
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return name
}

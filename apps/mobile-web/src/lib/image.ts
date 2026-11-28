import { LOGO_MAX_BYTES, LOGO_MAX_DIMENSION, LOGO_SOURCE_MAX_BYTES, base64DecodedSize } from '@fio/shared'

export class ImageValidationError extends Error {}

/**
 * Valida y comprime una imagen en el cliente (CA-02):
 *  - rechaza no-imágenes y archivos > 5 MB;
 *  - recorta al centro en cuadrado y escala a <= 256x256;
 *  - exporta WebP (o JPEG si el WebView no soporta WebP) bajando calidad
 *    hasta quedar <= 300 KB.
 */
export async function compressLogo(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new ImageValidationError('El archivo no es una imagen. Elige una foto JPG, PNG o WebP.')
  }
  if (file.size > LOGO_SOURCE_MAX_BYTES) {
    throw new ImageValidationError('La foto pesa más de 5 MB. Elige una más liviana.')
  }

  const img = await loadImage(file)
  const side = Math.min(img.width, img.height)
  const target = Math.min(LOGO_MAX_DIMENSION, side)
  const canvas = document.createElement('canvas')
  canvas.width = target
  canvas.height = target
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ImageValidationError('No se pudo procesar la imagen.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, target, target)

  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    let url = canvas.toDataURL('image/webp', quality)
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality)
    if (base64DecodedSize(url.slice(url.indexOf(',') + 1)) <= LOGO_MAX_BYTES) return url
  }
  throw new ImageValidationError('No pudimos reducir la imagen lo suficiente. Prueba con otra.')
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new ImageValidationError('No pudimos leer la imagen. Prueba con otra.'))
    }
    img.src = url
  })
}

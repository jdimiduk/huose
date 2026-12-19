/** Picture types the server accepts. */
export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
/** The server's upload limit. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const MAX_SIDE = 1600
const SMALL_ENOUGH = 1.5 * 1024 * 1024

/** Scale a picture down to at most 1600px on its longest side, re-encoded as WebP (or JPEG),
 * so uploads stay small. Pictures that are already small go up unchanged (keeping GIF
 * animation), and anything the browser can't decode is returned as-is for the server to judge. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size <= SMALL_ENOUGH && ACCEPTED_IMAGE_TYPES.includes(file.type)) return file

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const type of ['image/webp', 'image/jpeg']) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85))
      if (blob && blob.type === type) return blob // browsers without WebP encoding fall back to PNG
    }
    return file
  } finally {
    bitmap.close()
  }
}

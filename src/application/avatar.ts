const maxBytes = 5 * 1024 * 1024

export async function inspectAvatar(file: Blob): Promise<'image/png' | 'image/jpeg' | 'image/webp'> {
  if (!file.size || file.size > maxBytes) throw new Error('头像须为不超过 5 MiB 的 PNG、JPEG 或 WebP。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  const data = new DataView(bytes.buffer)
  let mime: 'image/png' | 'image/jpeg' | 'image/webp'
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) {
    mime = 'image/png'
    for (let at = 8; at + 12 <= bytes.length;) {
      if (text(at + 4, 4) === 'acTL') throw new Error('不支持动画头像。')
      const size = data.getUint32(at)
      if (at + size + 12 > bytes.length) throw new Error('图片内容不完整。')
      at += size + 12
    }
  } else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    mime = 'image/jpeg'
  } else if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    mime = 'image/webp'
    for (let at = 12; at + 8 <= bytes.length;) {
      if (['ANIM', 'ANMF'].includes(text(at, 4))) throw new Error('不支持动画头像。')
      const size = data.getUint32(at + 4, true)
      if (at + size + 8 > bytes.length) throw new Error('图片内容不完整。')
      at += size + 8 + size % 2
    }
  } else throw new Error('图片内容必须是 PNG、JPEG 或 WebP，不接受 SVG。')
  if (file.type !== mime) throw new Error('图片类型与实际内容不一致。')
  return mime
}

export async function prepareAvatar(file: Blob): Promise<Blob> {
  await inspectAvatar(file)
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('无法解码这张图片，旧头像未改变。') }
  try {
    if (bitmap.width > 4096 || bitmap.height > 4096) throw new Error('头像宽高均不得超过 4096 像素。')
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器无法处理图片。')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('头像转换失败。')), 'image/png'))
  } finally { bitmap.close() }
}

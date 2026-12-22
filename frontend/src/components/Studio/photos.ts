export async function jpeg(file: File) {
  if (
    file.size > 10000000 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw new Error("请选择 10 MB 内 JPG、PNG 或 WebP 图片")
  const image = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 1000 / Math.max(image.width, image.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("无法处理图片")
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.86, 0.7, 0.5, 0.35]) {
      const data = canvas.toDataURL("image/jpeg", quality).split(",")[1]
      if (data.length <= 700000) return data
    }
    throw new Error("图片过大，请缩小后重试")
  } finally {
    image.close()
  }
}
export function move<T>(items: T[], from: number, to: number) {
  const result = [...items]
  const [item] = result.splice(from, 1)
  result.splice(to, 0, item)
  return result
}

export type Photo = { ref: string; data: string }
export function remap(text: string, refs: Map<string, string>) {
  return text.replace(/!\[图片\]\(photo:([a-z0-9-]+)\)/g, (_, key: string) =>
    refs.has(key) ? `![图片](photo:${refs.get(key)})` : "",
  )
}

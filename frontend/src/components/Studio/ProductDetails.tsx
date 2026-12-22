import { Bold, Heading2, ImagePlus, List } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { jpeg, move, type Photo } from "./photos"
import { imageLine, VisualCopy } from "./VisualCopy"

export function Details({
  value,
  photos,
  write,
}: {
  photos: Photo[]
  value: string
  write: (s: string) => void
}) {
  const [source, setSource] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  function mark(prefix: string, suffix = "", fallback = "文字") {
    const el = area.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const line = suffix ? "" : a > 0 && value[a - 1] !== "\n" ? "\n" : ""
    const part = value.slice(a, b) || fallback
    const start = line + prefix
    const next = value.slice(0, a) + start + part + suffix + value.slice(b)
    if (next.length > 12000) return toast.error("详情最多 12000 字")
    write(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + start.length, a + start.length + part.length)
    })
  }
  return (
    <div className="rounded-lg border overflow-hidden">
      <div className="flex gap-2 p-2 border-b items-center">
        {["可视化", "Markdown"].map((t, i) => (
          <Button
            key={t}
            size="sm"
            type="button"
            variant={source === !!i ? "secondary" : "ghost"}
            aria-pressed={source === !!i}
            onClick={() => setSource(!!i)}
          >
            {t}
          </Button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">
          {value.length}/12000
        </span>
      </div>
      {!source ? (
        <VisualCopy value={value} photos={photos} write={write} />
      ) : (
        <>
          <div className="flex items-center gap-1 bg-muted/50 px-2 py-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => mark("## ", "", "小标题")}
            >
              <Heading2 />
              标题
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => mark("**", "**")}
            >
              <Bold />
              加粗
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => mark("- ", "", "卖点")}
            >
              <List />
              列表
            </Button>
          </div>
          <textarea
            ref={area}
            className="w-full p-3 text-sm min-h-28"
            aria-label="商品详情"
            placeholder="填写材质、尺寸、使用说明和包装清单"
            value={value}
            maxLength={12000}
            onChange={(e) => write(e.target.value)}
          />
        </>
      )}
    </div>
  )
}

export function Preview({ text, photos }: { text: string; photos: Photo[] }) {
  return (
    <div className="space-y-1 text-sm break-all whitespace-pre-wrap">
      {text.split("\n").map((line, i) => {
        const ref = imageLine.exec(line)?.[1]
        if (ref) {
          const photo = photos.find((img) => img.ref === ref)
          return photo ? (
            <img
              key={`${i}-${ref}`}
              alt="详情配图预览"
              src={`data:image/jpeg;base64,${photo.data}`}
              className="rounded w-full"
            />
          ) : null
        }
        const heading = line.startsWith("## ")
        const bullet = line.startsWith("- ")
        const body = heading
          ? line.slice(3)
          : bullet
            ? `• ${line.slice(2)}`
            : line
        return (
          <p
            key={`${i}-${line}`}
            className={heading ? "font-bold text-base pt-2" : "min-h-4"}
          >
            {body
              .split(/(\*\*[^*]+\*\*)/g)
              .map((s, k) =>
                k % 2 ? <strong key={`${k}-${s}`}>{s.slice(2, -2)}</strong> : s,
              )}
          </p>
        )
      })}
    </div>
  )
}

export function Pictures({
  images,
  write,
  busy,
  setBusy,
}: {
  images: string[]
  write: (items: string[], indices?: number[]) => void
  busy: boolean
  setBusy: (v: boolean) => void
}) {
  const indices = images.map((_, i) => i)
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<number | null>(null)
  async function add(files: File[]) {
    if (!files.length || busy) return
    if (files.length + images.length > 8)
      return toast.error("最多上传 8 张图片")
    setBusy(true)
    try {
      const added: string[] = []
      for (const f of files) added.push(await jpeg(f))
      write([...images, ...added])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "处理图片失败")
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset disabled={busy} className="flex flex-wrap gap-3">
      {images.map((img, i) => (
        <fieldset
          key={`${i}-${img.slice(-12)}`}
          draggable={!busy}
          onDragStart={() => {
            drag.current = i
          }}
          onDragEnd={() => {
            drag.current = null
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (drag.current !== null && !busy)
              write(
                move(images, drag.current, i),
                move(indices, drag.current, i),
              )
          }}
          className="w-24"
        >
          <img
            className="size-24 rounded-lg border object-contain cursor-move"
            draggable={false}
            src={`data:image/jpeg;base64,${img}`}
            alt={i === 0 ? "主图" : `附图 ${i}`}
          />
          <div className="flex justify-between text-xs pt-1">
            <button
              className="text-teal-600"
              type="button"
              disabled={!i}
              onClick={() => write(move(images, i, 0), move(indices, i, 0))}
            >
              {i ? "设为主图" : "主图"}
            </button>
            <button
              type="button"
              onClick={() =>
                write(
                  images.filter((_, j) => j !== i),
                  indices.filter((j) => j !== i),
                )
              }
            >
              移除
            </button>
          </div>
        </fieldset>
      ))}
      {images.length < 8 && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            add(Array.from(e.dataTransfer.files))
          }}
          className="size-24 rounded-lg border border-dashed bg-muted/30 text-xs text-muted-foreground hover:border-teal-600"
        >
          <ImagePlus className="mx-auto mb-2" />
          {busy ? "处理中…" : "添加图片"}
        </button>
      )}
      <input
        hidden
        ref={input}
        type="file"
        multiple
        aria-label="选择商品图片"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          add(Array.from(e.target.files ?? []))
          e.target.value = ""
        }}
      />
    </fieldset>
  )
}

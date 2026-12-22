import { Bold, Heading2, ImagePlus, List } from "lucide-react"
import { useLayoutEffect, useRef } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { Photo } from "./photos"

// The persisted format has a closed set of styles. Never store or inject HTML.
export const imageLine = /^!\[图片\]\(photo:([a-z0-9-]+)\)$/
function serialize(root: HTMLElement): string {
  function render(n: Node): string {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ""
    if (!(n instanceof HTMLElement)) return ""
    if (n.dataset.photo) return `![图片](photo:${n.dataset.photo})`
    if (n.tagName === "BR")
      return n.parentNode?.childNodes.length === 1 ? "" : "\n"
    const body = Array.from(n.childNodes).map(render).join("")
    if (n.tagName === "B" || n.tagName === "STRONG")
      return body ? `**${body}**` : ""
    if (n.tagName === "H2") return `## ${body}`
    if (n.tagName === "LI") return `- ${body}`
    if (n.tagName === "UL")
      return Array.from(n.childNodes).map(render).join("\n")
    return body
  }
  let result = ""
  let previousBlock = false
  for (const [i, node] of Array.from(root.childNodes).entries()) {
    const block =
      node instanceof HTMLElement &&
      ["DIV", "H2", "UL", "LI", "P"].includes(node.tagName)
    if (i > 0 && (previousBlock || block)) result += "\n"
    result += render(node)
    previousBlock = block
  }
  return result
}

function lineNode(line: string, photos: Photo[]) {
  const ref = imageLine.exec(line)?.[1]
  const el = document.createElement(
    line.startsWith("## ") ? "h2" : line.startsWith("- ") ? "li" : "p",
  )
  if (ref) {
    const src = photos.find((p) => p.ref === ref)?.data
    el.dataset.photo = ref
    el.contentEditable = "false"
    if (src) {
      const img = document.createElement("img")
      img.src = `data:image/jpeg;base64,${src}`
      img.alt = "详情配图"
      img.className = "h-32 rounded border object-contain"
      el.append(img)
    } else el.textContent = "未找到配图"
    return el
  }
  const text = line.replace(/^(## |- )/, "")
  if (!text) el.append(document.createElement("br"))
  else
    text.split(/(\*\*[^*]+\*\*)/g).forEach((part, i) => {
      if (i % 2) {
        const bold = document.createElement("strong")
        bold.textContent = part.slice(2, -2)
        el.append(bold)
      } else if (part) el.append(document.createTextNode(part))
    })
  return el
}

export function VisualCopy({
  value,
  write,
  photos,
}: {
  value: string
  write: (text: string) => void
  photos: Photo[]
}) {
  const area = useRef<HTMLDivElement>(null)
  const previous = useRef<string | undefined>(undefined)
  const refs = useRef<Photo[]>([])
  useLayoutEffect(() => {
    if (
      previous.current === value &&
      refs.current.length === photos.length &&
      refs.current.every(
        (p, i) => photos[i].data === p.data && photos[i].ref === p.ref,
      )
    )
      return
    area.current?.replaceChildren(
      ...value.split("\n").map((line) => lineNode(line, photos)),
    )
    previous.current = value
    refs.current = photos
  }, [value, photos])
  function sync() {
    const el = area.current
    if (!el) return
    const next = serialize(el)
    if (next.length > 12000) {
      toast.error("商品详情最多 12000 字")
      el.replaceChildren(
        ...value.split("\n").map((line) => lineNode(line, photos)),
      )
      return
    }
    previous.current = next
    write(next)
  }
  function format(command: string, arg?: string) {
    area.current?.focus()
    document.execCommand(command, false, arg)
    sync()
  }
  function insert(photo: Photo) {
    const el = area.current
    if (!el) return
    const selection = window.getSelection()
    const block = selection?.anchorNode?.parentElement?.closest("p,h2,li,div")
    const node = lineNode(`![图片](photo:${photo.ref})`, photos)
    if (block?.parentElement === el) block.after(node)
    else el.append(node)
    if (!node.nextSibling) node.after(lineNode("", photos))
    sync()
  }
  return (
    <div>
      <div className="flex gap-1 items-center flex-wrap px-2 py-1 bg-muted/40">
        {(
          [
            ["标题", Heading2, "formatBlock", "h2"],
            ["正文", null, "formatBlock", "p"],
            ["加粗", Bold, "bold"],
            ["列表", List, "insertUnorderedList"],
          ] as const
        ).map(([label, Icon, cmd, arg]) => (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            key={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => format(cmd, arg)}
          >
            {Icon && <Icon />}
            {label}
          </Button>
        ))}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: rich text and inline images require contentEditable. */}
      <div
        ref={area}
        role="textbox"
        aria-label="商品详情"
        aria-multiline="true"
        tabIndex={0}
        contentEditable
        suppressContentEditableWarning
        className="min-h-32 p-3 break-all whitespace-pre-wrap [&_h2]:text-lg [&_h2]:font-bold [&_li]:list-disc [&_li]:ml-5 [&_p]:min-h-5 [&_img]:my-2 focus:outline-teal-600"
        onInput={sync}
        onPaste={(e) => {
          e.preventDefault()
          format("insertText", e.clipboardData.getData("text/plain"))
        }}
        onDrop={(e) => e.preventDefault()}
      />
      {photos.length > 0 && (
        <div className="flex items-center flex-wrap gap-2 border-t p-2 text-xs text-muted-foreground">
          <ImagePlus className="size-4" />
          插入配图
          {photos.map((photo, i) => (
            <button
              key={photo.ref}
              type="button"
              aria-label={`插入配图 ${i + 1}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(photo)}
            >
              <img
                className="size-10 object-cover border rounded"
                alt=""
                src={`data:image/jpeg;base64,${photo.data}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

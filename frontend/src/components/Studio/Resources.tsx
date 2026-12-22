import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useId, useState } from "react"
import { toast } from "sonner"
import { type DraftWrite, type EntryInput, StudioService } from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import useAuth from "@/hooks/useAuth"
import { useLocked } from "@/hooks/useLocked"
import { handleError } from "@/utils"
import type { Fields } from "./Pricing"
import { jpeg } from "./photos"

export function useResources(kind: EntryInput["kind"], folder = "") {
  const { user } = useAuth()
  const cache = useQueryClient()
  const locked = useLocked("studio")
  const [page, setPage] = useState(0)
  const size = kind === "asset" ? 8 : 50
  const key = ["resources", user?.id, kind]
  const query = useQuery({
    queryKey: [...key, page, folder],
    queryFn: async () =>
      (
        await StudioService.entries({
          query: { kind, skip: page * size, q: folder },
        })
      ).data,
    gcTime: kind === "asset" ? 0 : 60000,
  })
  const change = useMutation({
    mutationFn: async (input: string | EntryInput[]) => {
      if (typeof input === "string")
        await StudioService.removeEntry({ path: { id: input } })
      else if (input.length === 1)
        await StudioService.writeEntry({ body: input[0] })
      else await StudioService.createResources({ body: input })
    },
    onSettled: () => {
      setPage(0)
      cache.invalidateQueries({ queryKey: key })
    },
    onSuccess: () => toast.success("资料已更新"),
    onError: (e) => handleError.call(toast.error, e),
  })
  const rows = query.data?.slice(0, size) ?? []
  const disabled = locked || change.isPending
  const controls = (
    <div className="flex gap-2 text-xs items-center">
      {query.isError && (
        <Button type="button" onClick={() => query.refetch()}>
          读取失败，重试
        </Button>
      )}
      {page > 0 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setPage(page - 1)}
        >
          上一页
        </Button>
      )}
      {(query.data?.length ?? 0) > size && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setPage(page + 1)}
        >
          下一页
        </Button>
      )}
    </div>
  )
  return {
    rows,
    controls,
    disabled,
    setPage,
    save: (title: string, details: Fields, id?: string) =>
      change.mutate([{ kind, title, details, id }]),
    batch: change.mutate,
    remove: (id?: string) => {
      if (id && window.confirm("删除这条资料？已复制的内容将保留。"))
        change.mutate(id)
    },
  }
}
export function Presets({
  kind,
  values,
  apply,
}: {
  kind: "matrix" | "profile"
  values: Fields
  apply: (d: Fields) => void
}) {
  const [name, setName] = useState("")
  const list = useResources(kind)
  const label = kind === "matrix" ? "规格模板" : "属性模板"
  return (
    <div className="space-y-2 py-2">
      <div className="flex gap-2">
        <Input
          aria-label={`${label}名称`}
          placeholder={`${label}名称`}
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          size="sm"
          type="button"
          variant="outline"
          disabled={
            list.disabled ||
            !name.trim() ||
            !Object.values(values).some((v) => v.trim())
          }
          onClick={() => list.save(name, values)}
        >
          另存为{label}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {list.rows.map((row) => (
          <div
            key={row.id}
            className="bg-muted text-xs rounded-md p-2 break-all"
          >
            <button
              type="button"
              className="text-teal-700"
              onClick={() => apply(row.details)}
            >
              套用 {row.title}
            </button>{" "}
            <button
              type="button"
              aria-label={`删除${row.title}`}
              disabled={list.disabled}
              onClick={() => list.remove(row.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {list.controls}
    </div>
  )
}
export function Profile({
  form,
  patch,
}: {
  form: DraftWrite
  patch: (d: Partial<DraftWrite>) => void
}) {
  const uid = useId()
  const values = {
    brand: form.brand ?? "",
    tags: form.tags ?? "",
    attributes: form.attributes ?? "",
    category: form.category,
  }
  return (
    <details className="text-sm bg-muted/40 rounded-lg p-3">
      <summary className="cursor-pointer">品牌、标签与属性模板</summary>
      <p className="text-xs text-muted-foreground py-2">
        分类用 / 分层，如 家居/厨房/杯具。套用模板将替换分类、品牌、标签与属性。
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label htmlFor={`${uid}-brand`}>
          品牌
          <Input
            id={`${uid}-brand`}
            maxLength={80}
            value={values.brand}
            onChange={(e) => patch({ brand: e.target.value })}
          />
        </label>
        <label htmlFor={`${uid}-tags`}>
          标签
          <Input
            id={`${uid}-tags`}
            maxLength={240}
            placeholder="逗号分隔"
            value={values.tags}
            onChange={(e) => patch({ tags: e.target.value })}
          />
        </label>
      </div>
      <label>
        商品属性
        <textarea
          maxLength={2000}
          className="w-full bg-background border rounded-md p-2"
          placeholder="材质、容量等，每行一个属性"
          value={values.attributes}
          onChange={(e) => patch({ attributes: e.target.value })}
        />
      </label>
      <Presets
        kind="profile"
        values={values}
        apply={(d) =>
          patch({
            brand: d.brand || "",
            tags: d.tags || "",
            category: d.category || "",
            attributes: d.attributes || "",
          })
        }
      />
    </details>
  )
}

async function processFiles(
  files: File[],
  square: boolean,
  mark: string,
  collage: boolean,
  quality: number,
  anchor: string,
  opacity: number,
) {
  const images: ImageBitmap[] = []
  try {
    for (const file of files) {
      const img = new Image()
      img.src = `data:image/jpeg;base64,${await jpeg(file)}`
      await img.decode()
      images.push(await createImageBitmap(img))
    }
    return (collage ? [images] : images.map((i) => [i])).map((group) => {
      const c = document.createElement("canvas"),
        first = group[0]
      const cols = Math.ceil(Math.sqrt(group.length)),
        rows = Math.ceil(group.length / cols)
      const side = collage
        ? Math.floor(1000 / cols)
        : Math.min(first.width, first.height)
      const crop = square || collage
      c.width = crop ? side * cols : first.width
      c.height = crop ? side * rows : first.height
      const ctx = c.getContext("2d")
      if (!ctx) throw Error("无法创建画布")
      ctx.fillStyle = "white"
      ctx.fillRect(0, 0, c.width, c.height)
      group.forEach((img, i) => {
        const edge = Math.min(img.width, img.height)
        if (crop)
          ctx.drawImage(
            img,
            (img.width - edge) / 2,
            (img.height - edge) / 2,
            edge,
            edge,
            side * (i % cols),
            side * Math.floor(i / cols),
            side,
            side,
          )
        else ctx.drawImage(img, 0, 0)
      })
      if (mark.trim()) {
        ctx.font = `bold ${Math.max(10, Math.round(c.width / 22))}px sans-serif`
        ctx.textAlign =
          anchor === "居中" ? "center" : anchor === "左上" ? "left" : "right"
        ctx.globalAlpha = opacity
        ctx.textBaseline = "middle"
        ctx.shadowColor = "black"
        ctx.shadowBlur = 4
        ctx.fillText(
          mark,
          c.width * (anchor === "居中" ? 0.5 : anchor === "左上" ? 0.04 : 0.96),
          c.height * (anchor === "居中" ? 0.5 : anchor === "左上" ? 0.1 : 0.9),
          c.width * 0.9,
        )
      }
      for (const q of [quality, 0.45, 0.3]) {
        const image = c.toDataURL("image/jpeg", q).split(",")[1]
        if (image.length <= 700000) return image
      }
      throw Error("图片过大，请调低质量")
    })
  } finally {
    for (const img of images) img.close()
  }
}

export function Assets({
  pick,
  disabled,
}: {
  pick?: (image: string) => void
  disabled?: boolean
}) {
  const [open, toggle] = useState(false)
  return (
    <details
      className="text-sm p-3 rounded-lg border"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">
        素材中心{pick ? " · 选用图片" : ""}
      </summary>
      {open && <Library pick={pick} disabled={disabled} />}
    </details>
  )
}
function Library({
  pick,
  disabled,
}: {
  pick?: (image: string) => void
  disabled?: boolean
}) {
  const uid = useId()
  const [folder, setFolder] = useState("默认")
  const [filter, setFilter] = useState("")
  const [anchor, position] = useState("右下"),
    [opacity, fade] = useState(1)
  const [square, crop] = useState(false),
    [collage, combine] = useState(false),
    [mark, watermark] = useState(""),
    [quality, compress] = useState(0.85)
  const [busy, setBusy] = useState(false)
  const lib = useResources("asset", filter)
  async function upload(files: File[]) {
    if (!files.length || files.length > 8)
      return toast.error("一次选择 1 至 8 张图片")
    setBusy(true)
    try {
      const data = await processFiles(
        files,
        square,
        mark,
        collage,
        quality,
        anchor,
        opacity,
      )
      const path = folder.trim()
      lib.batch(
        data.map((image, i) => ({
          kind: "asset",
          title: `${path}/${collage ? "拼图" : files[i].name}`.slice(0, 160),
          details: { image, folder: path },
        })),
      )
      setFilter(`${path}/`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "处理失败")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3 mt-3">
      <fieldset
        disabled={lib.disabled || busy}
        className="grid gap-2 sm:grid-cols-2"
      >
        <label htmlFor={`${uid}-folder`}>
          保存到文件夹
          <Input
            id={`${uid}-folder`}
            value={folder}
            maxLength={60}
            onChange={(e) => setFolder(e.target.value)}
          />
        </label>
        <label htmlFor={`${uid}-mark`}>
          文字水印
          <Input
            id={`${uid}-mark`}
            maxLength={48}
            value={mark}
            onChange={(e) => watermark(e.target.value)}
          />
        </label>
        {mark.trim() && (
          <>
            <label>
              水印位置{" "}
              <select value={anchor} onChange={(e) => position(e.target.value)}>
                <option>右下</option>
                <option>居中</option>
                <option>左上</option>
              </select>
            </label>
            <label>
              水印不透明度 {Math.round(opacity * 100)}%{" "}
              <input
                type="range"
                min=".1"
                max="1"
                step=".05"
                value={opacity}
                onChange={(e) => fade(Number(e.target.value))}
              />
            </label>
          </>
        )}
        <label>
          <input
            type="checkbox"
            checked={square}
            onChange={(e) => crop(e.target.checked)}
          />{" "}
          居中裁正方形
        </label>
        <label>
          <input
            type="checkbox"
            checked={collage}
            onChange={(e) => combine(e.target.checked)}
          />{" "}
          合并为拼图（方格）
        </label>
        <label>
          JPEG 质量 {Math.round(quality * 100)}%{" "}
          <input
            type="range"
            min=".5"
            max=".95"
            step=".05"
            value={quality}
            onChange={(e) => compress(+e.target.value)}
          />
        </label>
        <label htmlFor={`${uid}-asset`}>
          处理并入库（最多 8 张）
          <Input
            id={`${uid}-asset`}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={!folder.trim()}
            onChange={(e) => {
              upload(Array.from(e.target.files ?? []))
              e.target.value = ""
            }}
          />
        </label>
      </fieldset>
      <Input
        placeholder="搜索文件夹或文件名"
        aria-label="搜索素材"
        maxLength={100}
        value={filter}
        onChange={(e) => {
          lib.setPage(0)
          setFilter(e.target.value)
        }}
      />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {lib.rows.map((row) => (
          <div className="rounded-lg border p-2 text-xs" key={row.id}>
            <img
              className="object-contain aspect-square w-full bg-muted rounded"
              src={`data:image/jpeg;base64,${row.details.image}`}
              alt={row.title}
            />
            <p className="truncate my-1" title={row.title}>
              {row.title}
            </p>
            <div className="flex flex-wrap justify-between gap-1">
              {pick && (
                <button
                  type="button"
                  disabled={disabled}
                  className="text-teal-700 font-bold"
                  onClick={() => pick(row.details.image)}
                >
                  加入图库
                </button>
              )}
              <a
                download="asset.jpg"
                href={`data:image/jpeg;base64,${row.details.image}`}
              >
                下载
              </a>
              <button
                type="button"
                disabled={lib.disabled}
                onClick={() => lib.remove(row.id)}
              >
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
      {lib.controls}
    </div>
  )
}

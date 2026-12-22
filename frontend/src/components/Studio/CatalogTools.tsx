import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ImagePlus, Upload } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  type ProductInput,
  type ProductPublic,
  ProductsService,
  StudioService,
} from "@/client"
import { download } from "@/components/Orders/Editor"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { handleError } from "@/utils"

const header = "商品名称\t分类\tSKU\t规格\t成本（元）\t重量（克）"
function parse(text: string) {
  const items = new Map<string, ProductInput>()
  const codes = new Set<string>()
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  if (lines.length > 502) return { error: "每批最多 500 行" }
  for (const [i, line] of lines.entries()) {
    if (!line.trim() || (!i && line === header)) continue
    const parts = line.split("\t").map((v) => v.trim())
    const [name, category, sku, spec, cost, g] = parts
    const code = sku?.toUpperCase()
    if (
      parts.length !== 6 ||
      !name ||
      !code ||
      !spec ||
      !/^\d+(\.\d{1,2})?$/.test(cost) ||
      !/^\d+$/.test(g) ||
      codes.has(code)
    )
      return { error: `第 ${i + 1} 行格式有误或 SKU 重复，请检查六列数据` }
    codes.add(code)
    const key = JSON.stringify([name, category])
    const product = items.get(key) ?? { name, category, variants: [] }
    product.variants.push({
      code,
      spec,
      cost_cents: Math.round(Number(cost) * 100),
      weight_g: Number(g),
    })
    items.set(key, product)
  }
  return { products: [...items.values()], count: codes.size }
}
export function CatalogTools({
  rows,
  selected,
  onDone,
}: {
  rows: ProductPublic[]
  selected: string[]
  onDone: () => void
}) {
  const [mode, set] = useState("")
  const [text, write] = useState("")
  const data = parse(text)
  const cache = useQueryClient()
  const task = useMutation({
    mutationFn: async (fd: FormData) => {
      if (mode === "批量改分类")
        return (
          await StudioService.changeCategory({
            body: {
              category: String(fd.get("category")),
              ids: fd.getAll("id").map(String),
            },
          })
        ).data
      return (
        await StudioService.importProducts({
          body: { products: data.products ?? [] },
        })
      ).data
    },
    onSuccess: (r) => {
      toast.success(r.message)
      set("")
      write("")
      onDone()
      for (const k of ["products", "purchase-skus", "inventory"])
        cache.invalidateQueries({ queryKey: [k] })
    },
    onError: handleError.bind(toast.error),
  })
  return (
    <Dialog
      open={!!mode}
      onOpenChange={(v) => {
        if (!v) set("")
      }}
    >
      <Button variant="outline" onClick={() => set("批量导入")}>
        <Upload />
        批量导入
      </Button>
      <Button
        disabled={!rows.length}
        variant="outline"
        onClick={() => set("批量改分类")}
      >
        批量改分类
      </Button>
      <DialogContent className="sm:max-w-2xl max-h-[85dvh] overflow-auto">
        <DialogTitle>{mode}</DialogTitle>
        <DialogDescription>
          {mode === "批量导入"
            ? "复制 Excel 六列数据，以制表符分隔。相同名称和分类合并为同款，重复 SKU 整批拒绝，每批 100 款、500 行以内。"
            : "选择当前页商品，统一更新分类。"}
        </DialogDescription>
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            if (mode === "批量改分类" && !fd.has("id"))
              return toast.error("请先选择商品")
            task.mutate(fd)
          }}
        >
          {mode === "批量导入" ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  download(
                    new Blob([`\uFEFF${header}\r\n`], {
                      type: "text/tab-separated-values",
                    }),
                    "商品模板.tsv",
                  )
                }
              >
                下载模板
              </Button>
              <p>{header.split("\t").join(" · ")}</p>
              <textarea
                rows={6}
                className="w-full rounded-md border p-2"
                aria-label="商品批量数据"
                value={text}
                onChange={(e) => write(e.target.value)}
                placeholder="粘贴 Excel 数据"
              />
              {data.error ? (
                <p className="text-destructive">{data.error}</p>
              ) : (
                <>
                  <p>
                    {data.products?.length} 款 · {data.count} 个 SKU
                  </p>
                  {data.products?.map((p) => (
                    <p key={p.variants[0].code}>
                      {p.name} · {p.category} ·{" "}
                      {p.variants.map((v) => v.code).join("、")}
                    </p>
                  ))}
                </>
              )}
            </>
          ) : (
            <>
              <Input
                name="category"
                placeholder="新分类"
                maxLength={80}
                required
              />
              {rows.map((p) => (
                <label key={p.id} className="block">
                  <input
                    type="checkbox"
                    name="id"
                    value={p.id}
                    defaultChecked={selected.includes(p.id)}
                  />{" "}
                  {p.name} · {p.category}
                </label>
              ))}
            </>
          )}
          <Button
            disabled={task.isPending || (mode === "批量导入" && !data.count)}
          >
            确认{mode}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

async function jpeg(file: File) {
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
export function Gallery({ p, locked }: { p: ProductPublic; locked: boolean }) {
  const [open, set] = useState(false)
  const path = { id: p.id }
  const cache = useQueryClient()
  const cover = useQuery({
    queryKey: ["cover", p.cover_id],
    enabled: !!p.cover_id,
    staleTime: 300000,
    queryFn: async () =>
      (await ProductsService.cover({ path: { id: p.cover_id ?? "" } })).data,
  })
  const query = useQuery({
    queryKey: ["gallery", p.id],
    enabled: open,
    queryFn: async () => (await StudioService.gallery({ path })).data,
  })
  const change = useMutation({
    mutationFn: async (input: File | string) => {
      if (typeof input === "string")
        return (await StudioService.removeImage({ path: { id: input } })).data
      return (
        await StudioService.addImage({
          path,
          body: { data: await jpeg(input) },
        })
      ).data
    },
    onSuccess: (r) => {
      query.refetch()
      cache.invalidateQueries({ queryKey: ["products"] })
      toast.success(r.message)
    },
    onError: (e) => {
      if (e.name === "Error") toast.error(e.message)
      else handleError.call(toast.error, e)
    },
  })
  return (
    <Dialog open={open} onOpenChange={set}>
      <button
        type="button"
        onClick={() => set(true)}
        className="flex size-16 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/50 text-xs text-muted-foreground hover:border-teal-500 hover:text-teal-600"
      >
        {cover.data ? (
          <>
            <img
              alt={p.name}
              src={`data:image/jpeg;base64,${cover.data}`}
              className="size-full rounded-md object-cover"
            />
            <span className="sr-only">图库</span>
          </>
        ) : (
          <>
            <ImagePlus className="size-5" />
            图库
          </>
        )}
      </button>
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogTitle>{p.name} · 图库</DialogTitle>
        <DialogDescription>
          最多 8 张，首张为主图。本地压缩至最长边 1000 像素，JPEG 白底。
        </DialogDescription>
        {!locked && (
          <Input
            aria-label="上传商品图片"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={change.isPending || query.data?.length === 8}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) change.mutate(file)
              e.target.value = ""
            }}
          />
        )}
        {query.isError ? (
          <Button onClick={() => query.refetch()}>重试</Button>
        ) : !query.data?.length ? (
          <p>{query.isPending ? "加载中…" : "暂无图片"}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {query.data.map((img, i) => (
              <div key={img.id}>
                <img
                  className="aspect-square rounded-lg border object-contain"
                  alt={p.name}
                  src={`data:image/jpeg;base64,${img.data}`}
                />
                <div className="flex items-center justify-between text-sm">
                  {i === 0 ? "主图" : `附图 ${i}`}
                  {!locked && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={change.isPending}
                      onClick={() => {
                        if (img.id && confirm("确定移除此图片？"))
                          change.mutate(img.id)
                      }}
                    >
                      移除
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

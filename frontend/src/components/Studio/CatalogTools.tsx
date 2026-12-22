import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ImagePlus, Upload } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  type ProductInput,
  type ProductPublic,
  ProductsService,
  StudioService,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { download } from "@/lib/format"
import { handleError } from "@/utils"
import { jpeg, move } from "./photos"
import { Assets } from "./Resources"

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
      name.length > 150 ||
      category.length > 80 ||
      code?.length > 64 ||
      spec?.length > 100 ||
      Number(cost) > 9999999.99 ||
      Number(g) > 10000000 ||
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
  if (
    items.size > 100 ||
    codes.size > 500 ||
    [...items.values()].some((p) => p.variants.length > 100)
  )
    return { error: "每批最多 100 款、500 行，每款最多 100 个 SKU" }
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
  const upload = useMutation({
    mutationFn: async (file: File) =>
      (await ProductsService.previewProducts({ body: { file } })).data,
    onSuccess: write,
    onError: handleError.bind(toast.error),
  })
  const template = useMutation({
    mutationFn: async () =>
      download(
        (
          await ProductsService.downloadProductsTemplate({
            responseType: "blob",
          })
        ).data as Blob,
        "商品模板.xlsx",
      ),
    onError: handleError.bind(toast.error),
  })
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
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => template.mutate()}
                >
                  下载 Excel 模板
                </Button>
                <Input
                  className="sm:max-w-xs"
                  type="file"
                  aria-label="上传商品 Excel"
                  accept=".xlsx"
                  disabled={upload.isPending || task.isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (!file) return
                    if (file.size > 2000000)
                      return toast.error("文件不能超过 2 MB")
                    if (text && !confirm("替换当前预览数据？")) return
                    write("")
                    upload.mutate(file)
                  }}
                />
              </div>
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
                下载 TSV 模板
              </Button>
              <p>{header.split("\t").join(" · ")}</p>
              <textarea
                rows={6}
                disabled={upload.isPending}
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

function useCover(id?: string | null) {
  const ref = useRef<HTMLButtonElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    const target = ref.current
    if (!target || !id || visible) return
    if (!window.IntersectionObserver) {
      show(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) show(true)
      },
      { rootMargin: "160px" },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [visible, id])
  const cover = useQuery({
    queryKey: ["cover", id],
    enabled: !!id && visible,
    gcTime: 30000,
    staleTime: 300000,
    queryFn: async ({ signal }) =>
      (await ProductsService.cover({ signal, path: { id: id ?? "" } })).data,
  })
  return { ref, cover }
}
export function useGallery(id?: string) {
  return useQuery({
    queryKey: ["gallery", id],
    enabled: !!id,
    gcTime: 0,
    staleTime: 15000,
    queryFn: async ({ signal }) =>
      (await StudioService.gallery({ signal, path: { id: id ?? "" } })).data,
  })
}
export function Gallery({ p, locked }: { p: ProductPublic; locked: boolean }) {
  const [open, set] = useState(false)
  const path = { id: p.id }
  const cache = useQueryClient()
  const { ref, cover } = useCover(p.cover_id)
  const query = useGallery(open ? p.id : undefined)
  const drag = useRef<number | null>(null)
  const change = useMutation({
    mutationFn: async (input: File | string | string[] | { image: string }) => {
      if (Array.isArray(input))
        return (await ProductsService.orderGallery({ path, body: input })).data
      if (typeof input === "string")
        return (await StudioService.removeImage({ path: { id: input } })).data
      return (
        await StudioService.addImage({
          path,
          body: {
            data: input instanceof File ? await jpeg(input) : input.image,
          },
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
  function reorder(from: number, to: number) {
    if (!locked && query.data && !change.isPending && from !== to)
      change.mutate(
        move(
          query.data.map((img) => img.id ?? ""),
          from,
          to,
        ),
      )
  }
  return (
    <Dialog open={open} onOpenChange={set}>
      <button
        type="button"
        ref={ref}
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
          最多 8 张，可拖动排序，首张为主图。本地压缩至最长边 1000 像素，JPEG
          白底。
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
        {!locked && (
          <Assets
            disabled={change.isPending || query.data?.length === 8}
            pick={(image) => change.mutate({ image })}
          />
        )}
        {query.isError ? (
          <Button onClick={() => query.refetch()}>重试</Button>
        ) : !query.data?.length ? (
          <p>{query.isPending ? "加载中…" : "暂无图片"}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {query.data.map((img, i) => (
              <fieldset
                key={img.id}
                draggable={!locked}
                onDragStart={() => {
                  drag.current = i
                }}
                onDragEnd={() => {
                  drag.current = null
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag.current !== null) reorder(drag.current, i)
                }}
              >
                <img
                  draggable={false}
                  className="aspect-square rounded-lg border object-contain"
                  alt={p.name}
                  src={`data:image/jpeg;base64,${img.data}`}
                />
                <div className="flex items-center justify-between text-sm">
                  {i === 0 ? (
                    "主图"
                  ) : locked ? (
                    `附图 ${i}`
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => reorder(i, 0)}
                    >
                      设为主图
                    </Button>
                  )}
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
              </fieldset>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

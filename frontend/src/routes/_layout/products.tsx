import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import {
  ChevronDown,
  Copy,
  Download,
  Package,
  Plus,
  Search,
} from "lucide-react"
import { lazy, Suspense, useEffect, useState } from "react"
import { toast } from "sonner"
import {
  type DraftWrite,
  type ProductCreate,
  type ProductPublic,
  ProductsService,
  StudioService,
} from "@/client"
import { BatchEdit } from "@/components/Studio/BatchSpecs"
import { CatalogTools, Gallery } from "@/components/Studio/CatalogTools"
import { Drafts } from "@/components/Studio/Drafts"
import { remap } from "@/components/Studio/photos"
import { Workshop } from "@/components/Studio/Workshop"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import useAuth from "@/hooks/useAuth"
import { useLocked } from "@/hooks/useLocked"
import { downloadCsv, amount as money, quote } from "@/lib/format"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/products")({
  component: Catalog,
  head: () => ({ meta: [{ title: "商品库 · TK-ERP" }] }),
})

const ProductEditor = lazy(async () => ({
  default: (await import("@/components/Studio/ProductEditor")).ProductEditor,
}))

const size = 20

const views = {
  all: "全部",
  stocked: "有库存",
  empty: "无库存",
  missing: "缺主图",
  multiple: "多规格",
}
const sorts = {
  recent: "最新创建",
  stock_desc: "库存从高到低",
  stock_asc: "库存从低到高",
  cost_asc: "成本从低到高",
  cost_desc: "成本从高到低",
}
const initial = {
  q: "",
  skip: 0,
  category: undefined as string | undefined,
  view: "all" as keyof typeof views,
  sort: "recent" as keyof typeof sorts,
}
const columns =
  "lg:grid-cols-[18px_minmax(0,2.5fr)_minmax(0,1fr)_70px_82px_124px]"
const link = "text-teal-700 hover:underline dark:text-teal-300"
function exportRows(rows: ProductPublic[]) {
  const lines = [
    "商品名称,分类,SKU,规格,成本（元）,重量（克）,库存",
    ...rows.flatMap((p) =>
      p.variants.map((v) =>
        [
          quote(p.name),
          quote(p.category || ""),
          quote(v.code),
          quote(v.spec),
          money(v.cost_cents),
          v.weight_g,
          v.stock ?? 0,
        ].join(","),
      ),
    ),
  ]
  downloadCsv(lines, "商品库存.csv")
}
function Catalog() {
  const restricted = useLocked("products")
  const { user } = useAuth()
  const cache = useQueryClient()
  const [draft, setDraft] = useState<DraftWrite>()
  const [editing, setEditing] = useState<ProductPublic | null>()
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState(initial)
  const [selected, select] = useState<string[]>([])
  function update(next: Partial<typeof initial>) {
    select([])
    setFilter((prev) => ({ ...prev, skip: 0, ...next }))
  }
  function reset() {
    setSearch("")
    update(initial)
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      if (filter.q !== search.trim()) {
        select([])
        setFilter((prev) => ({ ...prev, q: search.trim(), skip: 0 }))
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [search, filter.q])
  const { data, isError, refetch } = useQuery({
    queryKey: ["products", user?.id, filter],
    enabled: !!user,
    gcTime: 60000,
    queryFn: async ({ signal }) =>
      (
        await ProductsService.readProducts({
          signal,
          query: { ...filter, limit: size },
        })
      ).data,
  })
  const copy = useMutation({
    mutationFn: async (p: ProductPublic) => {
      const images = (await StudioService.gallery({ path: { id: p.id } })).data
      const refs = new Map(images.map((img, i) => [img.id ?? "", `new-${i}`]))
      return {
        name: `${p.name.slice(0, 145)} 副本`,
        brand: p.brand,
        tags: p.tags,
        attributes: p.attributes,
        category: p.category ?? "",
        description: remap(p.description ?? "", refs),
        images: images.map((img) => img.data),
        variants: p.variants.map((v) => ({
          spec: v.spec,
          code: "",
          cost: money(v.cost_cents),
          weight: String(v.weight_g),
          image_ref: refs.get(v.image_ref ?? "") ?? "",
        })),
      }
    },
    onSuccess: (value) => {
      setDraft(value)
      setEditing(null)
      toast.info("已复制商品，请为副本填写新 SKU 编码")
    },
    onError: handleError.bind(toast.error),
  })
  const change = useMutation({
    mutationFn: async (
      action: { body: ProductCreate; id?: string } | { remove: string },
    ) => {
      if ("remove" in action)
        await ProductsService.deleteProduct({ path: { id: action.remove } })
      else if (action.id)
        await ProductsService.updateProduct({
          path: { id: action.id },
          body: action.body,
        })
      else await ProductsService.createProduct({ body: action.body })
    },
    onSuccess: (_, action) => {
      if ("remove" in action) {
        if (data?.data.length === 1)
          setFilter({ ...filter, skip: Math.max(0, filter.skip - size) })
      } else if (!action.id) {
        setSearch("")
        setFilter(initial)
      }
      setDraft(undefined)
      setEditing(undefined)
      select([])
      for (const key of [
        "products",
        "purchase-skus",
        "inventory",
        "product-drafts",
      ])
        cache.invalidateQueries({ queryKey: [key] })
      toast.success("remove" in action ? "已删除商品" : "商品已保存")
    },
    onError: handleError.bind(toast.error),
  })
  const rows = data?.data ?? []
  const checked = rows.filter((p) => selected.includes(p.id))
  const all = rows.length > 0 && checked.length === rows.length
  const filtered =
    !!filter.q || filter.category !== undefined || filter.view !== "all"
  const categories = new Set(data?.categories)
  for (const path of data?.categories ?? []) {
    const parts = path.split("/")
    while (parts.length > 1) {
      parts.pop()
      categories.add(parts.join("/"))
    }
  }
  if (filter.category !== undefined) categories.add(filter.category)
  useEffect(() => {
    if (data && filter.skip && filter.skip >= data.count) {
      select([])
      setFilter((prev) => ({ ...prev, skip: 0 }))
    }
  }, [data, filter.skip])
  return (
    <section className="space-y-3 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-bold">商品库</h1>
          <span className="text-xs text-muted-foreground">
            本地商品 · 跨店共享
          </span>
        </div>
        {!restricted && (
          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:flex-wrap sm:w-auto">
            <Drafts
              userId={user?.id}
              edit={(value) => {
                setDraft(value)
                setEditing(null)
              }}
            />
            <CatalogTools
              rows={rows}
              selected={selected}
              onDone={() => select([])}
            />
            <Button
              className="bg-teal-700 text-white hover:bg-teal-800"
              onClick={() => setEditing(null)}
            >
              <Plus />
              新增商品
            </Button>
          </div>
        )}
      </div>
      <Workshop products={checked} />
      <div className="panel overflow-hidden text-sm">
        <div className="flex overflow-x-auto justify-between gap-2 border-b px-2 text-xs sm:justify-start sm:gap-6 sm:px-5 sm:text-sm">
          {(Object.keys(views) as (keyof typeof views)[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={filter.view === v}
              onClick={() => update({ view: v })}
              className="flex shrink-0 flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 border-transparent py-2 sm:py-4 text-muted-foreground hover:text-foreground aria-pressed:border-teal-600 aria-pressed:text-teal-700 aria-pressed:font-semibold dark:aria-pressed:text-teal-300"
            >
              {views[v]}
              <span className="rounded bg-muted px-1.5 text-xs tabular-nums">
                {data?.counts[v] ?? "–"}
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 p-3 sm:p-4 items-center">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="搜索商品"
              type="search"
              className="pl-9"
              placeholder="名称、SKU、规格、分类、品牌或标签"
              maxLength={150}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="h-9 min-w-0 flex-1 sm:flex-none max-w-40 rounded-md border px-2 bg-background"
            aria-label="商品分类"
            value={filter.category === undefined ? "" : `c${filter.category}`}
            onChange={(e) =>
              update({
                category: e.target.value ? e.target.value.slice(1) : undefined,
              })
            }
          >
            <option value="">全部分类</option>
            {[...categories].sort().map((c) => (
              <option key={c} value={`c${c}`}>
                {c
                  ? "　".repeat(c.split("/").length - 1) + c.split("/").pop()
                  : "未分类"}
              </option>
            ))}
          </select>
          <select
            aria-label="商品排序"
            className="h-9 min-w-0 flex-1 sm:flex-none rounded-md border px-2 bg-background"
            value={filter.sort}
            onChange={(e) =>
              update({ sort: e.target.value as keyof typeof sorts })
            }
          >
            {Object.entries(sorts).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
          <Button variant="ghost" size="sm" onClick={reset}>
            重置
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 items-center px-4 pb-3 text-xs text-muted-foreground">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-teal-600"
              ref={(el) => {
                if (el) el.indeterminate = checked.length > 0 && !all
              }}
              checked={all}
              disabled={!rows.length}
              onChange={() => select(all ? [] : rows.map((p) => p.id))}
            />
            全选本页
          </label>
          {checked.length > 0 && (
            <>
              {!restricted && (
                <BatchEdit
                  ids={checked.map((p) => p.id)}
                  clear={() => select([])}
                />
              )}
              <span className={link}>已选 {checked.length} 款</span>
              <button
                type="button"
                className={`flex items-center gap-1 ${link}`}
                onClick={() => exportRows(checked)}
              >
                <Download className="size-4" />
                导出所选
              </button>
            </>
          )}
          {data && (
            <span className="ml-auto">
              {data.count} 款商品 · {data.sku_count} 个 SKU
            </span>
          )}
        </div>
        <div
          className={`hidden items-center gap-3 bg-muted/70 px-4 py-3 text-xs font-medium text-muted-foreground lg:grid ${columns}`}
        >
          <span />
          <span>商品信息</span>
          <span>采购成本</span>
          <span>在库数量</span>
          <span>库存状态</span>
          <span>操作</span>
        </div>
        {isError ? (
          <Button className="m-4" variant="outline" onClick={() => refetch()}>
            加载失败，重新加载
          </Button>
        ) : !data ? (
          <p className="p-6">加载中…</p>
        ) : !rows.length ? (
          <div className="text-center py-14 space-y-3">
            <Package className="size-10 text-muted-foreground mx-auto" />
            <h2>{filtered ? "没有匹配的商品" : "建立你的第一款商品"}</h2>
            {filtered && (
              <Button variant="outline" onClick={reset}>
                清空筛选
              </Button>
            )}
          </div>
        ) : (
          rows.map((p) => {
            const stock = p.variants.reduce((sum, v) => sum + (v.stock ?? 0), 0)
            const costs = p.variants.map((v) => v.cost_cents)
            const min = Math.min(...costs),
              max = Math.max(...costs)
            const selectedRow = selected.includes(p.id)
            return (
              <article
                key={p.id}
                className="border-t hover:bg-muted/20 data-[checked=true]:bg-teal-500/5"
                data-checked={selectedRow}
              >
                <div
                  className={`grid items-center grid-cols-[18px_1fr_auto_auto] gap-3 p-4 ${columns}`}
                >
                  <input
                    type="checkbox"
                    className="accent-teal-600 size-4"
                    aria-label={`选择${p.name}`}
                    checked={selectedRow}
                    onChange={() =>
                      select(
                        selectedRow
                          ? selected.filter((id) => id !== p.id)
                          : [...selected, p.id],
                      )
                    }
                  />
                  <div className="col-span-3 flex min-w-0 items-start gap-3 lg:col-span-1">
                    <Gallery p={p} locked={restricted} />
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        disabled={restricted}
                        className="block text-left font-semibold break-all enabled:hover:text-teal-600"
                        onClick={() => setEditing(p)}
                      >
                        {p.name}
                      </button>
                      <p className="text-xs text-muted-foreground break-all">
                        {[p.category || "未分类", p.brand, p.tags]
                          .filter(Boolean)
                          .join(" · ")}
                        {user?.is_superuser && ` · ${p.owner_name}`}
                      </p>
                      {p.variants.length === 1 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground break-all">
                          <Sku code={p.variants[0].code} />
                          <span>
                            {p.variants[0].spec} · {p.variants[0].weight_g} g
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="col-start-2 lg:col-auto tabular-nums font-medium">
                    <span className="lg:hidden">成本 </span>¥{money(min)}
                    {min !== max && ` – ¥${money(max)}`}
                  </div>
                  <span className="tabular-nums">
                    <span className="lg:sr-only">库存 </span>
                    {stock}
                  </span>
                  <span
                    className={`rounded-full px-2 py-1 inline-flex w-fit items-center gap-1.5 text-xs ${stock > 0 ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}
                  >
                    <span className="size-1.5 rounded-full bg-current" />
                    {stock > 0 ? "有库存" : "无库存"}
                  </span>
                  <div className="col-span-4 flex justify-end lg:justify-start lg:col-span-1 gap-4">
                    {restricted ? (
                      "只读"
                    ) : (
                      <>
                        <button
                          type="button"
                          className={link}
                          onClick={() => setEditing(p)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className={link}
                          disabled={copy.isPending}
                          onClick={() => copy.mutate(p)}
                        >
                          复制
                        </button>
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-destructive"
                          disabled={change.isPending}
                          onClick={() => {
                            if (
                              confirm(
                                `确定删除「${p.name}」及其全部 SKU？此操作无法撤销。`,
                              )
                            )
                              change.mutate({ remove: p.id })
                          }}
                        >
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {p.variants.length > 1 && (
                  <details className="group mx-4 mb-3 ml-12 text-xs">
                    <summary
                      className={`flex items-center gap-2 cursor-pointer ${link}`}
                    >
                      <ChevronDown className="size-4 group-open:rotate-180" />
                      {p.variants.length} 个 SKU{" "}
                      <span className="text-muted-foreground truncate">
                        {p.variants[0].code} 等
                      </span>
                    </summary>
                    <div className="mt-2 divide-y rounded-md bg-muted/40">
                      {p.variants.map((v) => (
                        <div
                          key={v.id}
                          className="grid grid-cols-2 gap-2 px-3 py-2 sm:grid-cols-[2fr_2fr_1fr_1fr_1fr] items-center break-all"
                        >
                          <Sku code={v.code} />
                          <span>{v.spec}</span>
                          <span>{v.weight_g} g</span>
                          <span>¥{money(v.cost_cents)}</span>
                          <span>库存 {v.stock ?? 0}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </article>
            )
          })
        )}
        {data && (filter.skip > 0 || data.count > size) && (
          <div className="flex gap-3 justify-end items-center border-t p-3 text-sm">
            <Button
              variant="outline"
              size="sm"
              disabled={!filter.skip}
              onClick={() => update({ skip: filter.skip - size })}
            >
              上一页
            </Button>
            第 {filter.skip / size + 1} 页
            <Button
              size="sm"
              variant="outline"
              disabled={filter.skip + size >= data.count}
              onClick={() => update({ skip: filter.skip + size })}
            >
              下一页
            </Button>
          </div>
        )}
      </div>
      {copy.isPending && (
        <div className="fixed inset-0 z-50 bg-background/70 grid place-items-center">
          正在复制商品资料…
        </div>
      )}
      {editing !== undefined && (
        <Suspense fallback={<p role="status">正在加载商品编辑器…</p>}>
          <ProductEditor
            draft={draft}
            product={rows.find((row) => row.id === editing?.id) ?? editing}
            pending={change.isPending}
            close={() => {
              setDraft(undefined)
              setEditing(undefined)
            }}
            save={(body) => change.mutate({ body, id: editing?.id })}
          />
        </Suspense>
      )}
    </section>
  )
}

function Sku({ code }: { code: string }) {
  return (
    <button
      type="button"
      aria-label={`复制 SKU ${code}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code)
          toast.success("已复制 SKU")
        } catch {
          toast.error("复制失败，请手动复制")
        }
      }}
      className="inline-flex items-center gap-1 text-xs font-mono break-all text-muted-foreground hover:text-teal-600"
    >
      {code}
      <Copy className="size-3 shrink-0" />
    </button>
  )
}

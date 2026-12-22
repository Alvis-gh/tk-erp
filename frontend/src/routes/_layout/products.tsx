import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import {
  ChevronDown,
  Copy,
  Download,
  Package,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  type ProductInput,
  type ProductPublic,
  ProductsService,
} from "@/client"
import { download } from "@/components/Orders/Editor"
import { CatalogTools, Gallery } from "@/components/Studio/CatalogTools"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import useAuth from "@/hooks/useAuth"
import { useLocked } from "@/hooks/useLocked"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/products")({
  component: Catalog,
  head: () => ({ meta: [{ title: "商品库 · TK-ERP" }] }),
})

const size = 20
const money = (cents: number) => (cents / 100).toFixed(2)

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
  "lg:grid-cols-[18px_minmax(0,2.5fr)_minmax(0,1fr)_70px_82px_90px]"
const link = "text-teal-700 hover:underline dark:text-teal-300"
const quote = (s: string) =>
  `"${/^\s*[=+@－＋＝＠-]|^[\t\r\n]/.test(s) ? "'" : ""}${s.replace(/"/g, '""')}"`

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
  download(
    new Blob(["\uFEFF", lines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
    "商品库存.csv",
  )
}
function Catalog() {
  const restricted = useLocked("products")
  const { user } = useAuth()
  const cache = useQueryClient()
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
    queryFn: async () =>
      (
        await ProductsService.readProducts({
          query: { ...filter, limit: size },
        })
      ).data,
  })
  const change = useMutation({
    mutationFn: async (
      action: { body: ProductInput; id?: string } | { remove: string },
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
      setEditing(undefined)
      select([])
      for (const key of ["products", "purchase-skus", "inventory"])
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
  if (filter.category !== undefined) categories.add(filter.category)
  useEffect(() => {
    if (data && filter.skip && filter.skip >= data.count) {
      select([])
      setFilter((prev) => ({ ...prev, skip: 0 }))
    }
  }, [data, filter.skip])
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-bold">商品库</h1>
          <span className="text-xs text-muted-foreground">
            本地商品 · 跨店共享
          </span>
        </div>
        {!restricted && (
          <div className="flex flex-wrap gap-2">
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
      <div className="panel overflow-hidden text-sm">
        <div className="flex overflow-x-auto justify-between gap-2 border-b px-2 text-xs sm:justify-start sm:gap-6 sm:px-5 sm:text-sm">
          {(Object.keys(views) as (keyof typeof views)[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={filter.view === v}
              onClick={() => update({ view: v })}
              className="flex shrink-0 flex-col sm:flex-row items-center gap-1 sm:gap-2 border-b-2 border-transparent py-4 text-muted-foreground hover:text-foreground aria-pressed:border-teal-600 aria-pressed:text-teal-700 aria-pressed:font-semibold dark:aria-pressed:text-teal-300"
            >
              {views[v]}
              <span className="rounded bg-muted px-1.5 text-xs tabular-nums">
                {data?.counts[v] ?? "–"}
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 p-4 items-center">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="搜索商品"
              type="search"
              className="pl-9"
              placeholder="搜索商品名称、SKU、规格或分类"
              maxLength={150}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="h-9 max-w-40 rounded-md border px-2 bg-background"
            aria-label="商品分类"
            value={filter.category === undefined ? "" : `c${filter.category}`}
            onChange={(e) =>
              update({
                category: e.target.value ? e.target.value.slice(1) : undefined,
              })
            }
          >
            <option value="">全部分类</option>
            {[...categories].map((c) => (
              <option key={c} value={`c${c}`}>
                {c || "未分类"}
              </option>
            ))}
          </select>
          <select
            aria-label="商品排序"
            className="h-9 rounded-md border px-2 bg-background"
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
                        {p.category || "未分类"}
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
      {editing !== undefined && (
        <Editor
          product={editing}
          pending={change.isPending}
          close={() => setEditing(undefined)}
          save={(body) => change.mutate({ body, id: editing?.id })}
        />
      )}
    </section>
  )
}

function Editor({
  product,
  pending,
  close,
  save,
}: {
  product: ProductPublic | null
  pending: boolean
  close: () => void
  save: (body: ProductInput) => void
}) {
  const [rows, setRows] = useState(
    () => product?.variants.map((_, i) => i) ?? [0],
  )
  const next = useRef(rows.length)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const get = (name: string) => String(form.get(name) ?? "").trim()
    const variants = rows.map((i) => ({
      code: get(`code${i}`).toUpperCase(),
      spec: get(`spec${i}`),
      cost_cents: Math.round(Number(get(`cost${i}`)) * 100),
      weight_g: Number(get(`weight${i}`)),
    }))
    if (!get("name") || variants.some((v) => !v.code || !v.spec))
      return toast.error("名称、编码和规格不能为空")
    if (new Set(variants.map((v) => v.code)).size !== variants.length)
      return toast.error("SKU 编码不能重复")
    save({ name: get("name"), category: get("category"), variants })
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close()
      }}
    >
      <DialogContent className="sm:max-w-3xl max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{product ? "编辑商品" : "新增商品"}</DialogTitle>
        <DialogDescription>
          每个规格使用独立编码，同一账号下不可重复。采购成本使用人民币。
        </DialogDescription>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <label htmlFor="product-name">
              商品名称
              <Input
                id="product-name"
                required
                name="name"
                maxLength={150}
                defaultValue={product?.name}
                placeholder="例如 轻量运动水杯"
              />
            </label>
            <label htmlFor="product-category">
              分类（选填）
              <Input
                id="product-category"
                name="category"
                maxLength={80}
                defaultValue={product?.category}
                placeholder="例如 户外用品"
              />
            </label>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-medium">规格明细 · {rows.length}</h3>
            {rows.map((i) => {
              const v = product?.variants[i]
              return (
                <div
                  className="grid grid-cols-2 sm:grid-cols-[1.5fr_1.5fr_1fr_1fr_auto] items-end gap-2 text-xs p-3 bg-muted/40 rounded-lg"
                  key={i}
                >
                  <label htmlFor={`product-code${i}`}>
                    SKU 编码
                    <Input
                      id={`product-code${i}`}
                      required
                      name={`code${i}`}
                      maxLength={64}
                      defaultValue={v?.code}
                      placeholder="CUP-BL-500"
                    />
                  </label>
                  <label htmlFor={`product-spec${i}`}>
                    规格
                    <Input
                      id={`product-spec${i}`}
                      required
                      name={`spec${i}`}
                      maxLength={100}
                      defaultValue={v?.spec}
                      placeholder="蓝色 / 500ml"
                    />
                  </label>
                  <label htmlFor={`product-cost${i}`}>
                    成本（元）
                    <Input
                      id={`product-cost${i}`}
                      required
                      type="number"
                      min="0"
                      max="9999999.99"
                      step="0.01"
                      name={`cost${i}`}
                      defaultValue={v ? money(v.cost_cents) : undefined}
                      placeholder="0.00"
                    />
                  </label>
                  <label htmlFor={`product-weight${i}`}>
                    重量（克）
                    <Input
                      id={`product-weight${i}`}
                      required
                      type="number"
                      min="0"
                      max="10000000"
                      step="1"
                      name={`weight${i}`}
                      defaultValue={v?.weight_g}
                      placeholder="0"
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={rows.length === 1}
                    aria-label="移除规格"
                    onClick={() => setRows(rows.filter((k) => k !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )
            })}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={rows.length >= 100}
              onClick={() => setRows([...rows, next.current++])}
            >
              <Plus />
              添加规格
            </Button>
          </div>
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={close}
            >
              取消
            </Button>
            <Button disabled={pending}>保存商品</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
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

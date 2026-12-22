import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Package, Plus, Search, Trash2 } from "lucide-react"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  type ProductInput,
  type ProductPublic,
  ProductsService,
} from "@/client"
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

function Catalog() {
  const restricted = useLocked("products")
  const { user } = useAuth()
  const cache = useQueryClient()
  const [editing, setEditing] = useState<ProductPublic | null>()
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState({ q: "", skip: 0 })
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilter((prev) =>
          prev.q === search.trim() ? prev : { q: search.trim(), skip: 0 },
        ),
      250,
    )
    return () => clearTimeout(timer)
  }, [search])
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
        setFilter({ q: "", skip: 0 })
      }
      setEditing(undefined)
      cache.invalidateQueries({ queryKey: ["products"] })
      toast.success("remove" in action ? "已删除商品" : "商品已保存")
    },
    onError: handleError.bind(toast.error),
  })
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">商品库</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            独立管理本地商品，不受店铺筛选影响
          </p>
        </div>
        {!restricted && (
          <div className="flex gap-2 flex-wrap">
            <CatalogTools rows={data?.data ?? []} />
            <Button onClick={() => setEditing(null)}>
              <Plus />
              新增商品
            </Button>
          </div>
        )}
      </div>
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b">
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="搜索商品"
              type="search"
              className="pl-9"
              placeholder="搜索商品、分类、SKU 或规格"
              maxLength={150}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {data && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {data.count} 款商品 · {data.sku_count} 个 SKU
            </p>
          )}
        </div>
        {isError ? (
          <Button className="m-4" variant="outline" onClick={() => refetch()}>
            加载失败，重新加载
          </Button>
        ) : !data ? (
          <p className="p-6">加载中…</p>
        ) : !data.data.length ? (
          <div className="py-16 px-4 text-center space-y-3">
            <Package className="mx-auto size-12 rounded-xl p-2.5 bg-teal-100 text-teal-800" />
            <h2 className="font-semibold">
              {filter.q ? "没有匹配的商品" : "建立你的第一款商品"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {filter.q
                ? "试试其他名称或 SKU 编码"
                : "同款不同颜色、尺码可分别设置 SKU，后续用于采购和库存管理。"}
            </p>
            <Button
              disabled={restricted && !filter.q}
              variant="outline"
              onClick={() => (filter.q ? setSearch("") : setEditing(null))}
            >
              {filter.q ? "清除搜索" : "录入第一款商品"}
            </Button>
          </div>
        ) : (
          <div className="divide-y">
            {data.data.map((p) => (
              <article key={p.id}>
                <div className="flex items-center justify-between gap-2 px-4 py-3 bg-muted/40">
                  <div className="min-w-0">
                    <h2 className="font-semibold break-all">{p.name}</h2>
                    <p className="text-xs text-muted-foreground break-all">
                      {p.category || "未分类"} · {p.variants.length} 个 SKU
                      {user?.is_superuser && ` · 维护人 ${p.owner_name}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap">
                    <Gallery p={p} locked={restricted} />
                    {!restricted && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditing(p)}
                        >
                          编辑
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={change.isPending}
                          onClick={() => {
                            if (
                              confirm(
                                "确定删除「" +
                                  p.name +
                                  "」及其全部 SKU？此操作无法撤销。",
                              )
                            )
                              change.mutate({ remove: p.id })
                          }}
                        >
                          删除
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="divide-y px-4">
                  {p.variants.map((v) => (
                    <div
                      key={v.id}
                      className="grid grid-cols-2 sm:grid-cols-[2fr_2fr_1fr_1fr_1fr] gap-2 py-3 text-sm items-center"
                    >
                      <span className="font-mono break-all">{v.code}</span>
                      <span className="break-all">{v.spec}</span>
                      <span className="tabular-nums sm:text-right">
                        <span className="text-xs text-muted-foreground">
                          成本{" "}
                        </span>
                        ¥{money(v.cost_cents)}
                      </span>
                      <span className="tabular-nums sm:text-right">
                        {v.weight_g} g
                      </span>
                      <span className="tabular-nums sm:text-right text-teal-700 dark:text-teal-300">
                        库存 {v.stock ?? 0}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
        {data && (filter.skip > 0 || data.count > size) && (
          <div className="flex gap-3 justify-end items-center border-t p-3 text-sm">
            <Button
              variant="outline"
              size="sm"
              disabled={!filter.skip}
              onClick={() => setFilter({ ...filter, skip: filter.skip - size })}
            >
              上一页
            </Button>
            第 {filter.skip / size + 1} 页
            <Button
              size="sm"
              variant="outline"
              disabled={filter.skip + size >= data.count}
              onClick={() => setFilter({ ...filter, skip: filter.skip + size })}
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

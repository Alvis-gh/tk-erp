import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { ClipboardList, Plus, Truck } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  PurchasesService as api,
  type PurchaseInput,
  type PurchasePublic,
  type SupplierInput,
  type SupplierPublic,
} from "@/client"
import { PurchaseEditor, yuan } from "@/components/PurchaseEditor"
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
import { useWarehouses, warehouseSelect } from "@/hooks/useWarehouses"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/purchases")({
  component: Purchases,
  head: () => ({ meta: [{ title: "采购管理 · TK-ERP" }] }),
})
const states = {
  all: "全部",
  pending: "待收货",
  received: "已入库",
  cancelled: "已作废",
}
type Status = keyof typeof states
type Action =
  | { order: PurchaseInput }
  | { id: string; action: "cancel" | "receive"; warehouse_id?: string }
  | { remove: string }
  | { supplier: SupplierInput; id?: string }
const sum = (o: PurchasePublic) =>
  o.lines.reduce((n, l) => n + l.quantity * l.price_cents, 0)
const date = (s: string) =>
  new Date(s).toLocaleString("zh-CN", { hour12: false })
const number = (o: PurchasePublic) => o.id.slice(0, 8).toUpperCase()

function Purchases() {
  const restricted = useLocked("purchases")
  const { user } = useAuth()
  const cache = useQueryClient()
  const warehouses = useWarehouses()
  const [destinations, setDestinations] = useState<Record<string, string>>({})
  const destination = (id: string) =>
    destinations[id] ?? warehouses.data?.[0]?.id
  const [directory, setDirectory] = useState(false)
  const [editor, setEditor] = useState<"order" | "supplier" | SupplierPublic>()
  const [status, setStatus] = useState<Status>("all")
  const [skip, setSkip] = useState(0)
  const [q, setQ] = useState("")
  const [keyword, setKeyword] = useState("")
  const suppliers = useQuery({
    queryKey: ["suppliers", user?.id],
    enabled: !!user,
    queryFn: async () => (await api.listSuppliers()).data,
  })
  const orders = useQuery({
    queryKey: ["purchases", user?.id, status, skip, q],
    enabled: !!user && !directory,
    queryFn: async () =>
      (await api.listPurchases({ query: { q, status, skip } })).data,
  })
  const list = suppliers.data ?? []
  const visible = list.filter((s) =>
    [s.name, s.contact, s.phone, s.notes].some((v) =>
      v?.toLowerCase().includes(keyword.trim().toLowerCase()),
    ),
  )
  const page = orders.data
  const change = useMutation({
    mutationFn: async (a: Action) => {
      if ("order" in a) await api.createPurchase({ body: a.order })
      else if ("action" in a)
        await api.resolvePurchase({
          path: { id: a.id, action: a.action },
          query: { warehouse_id: a.warehouse_id },
        })
      else if ("remove" in a)
        await api.removeSupplier({ path: { id: a.remove } })
      else if (a.id)
        await api.editSupplier({ path: { id: a.id }, body: a.supplier })
      else await api.addSupplier({ body: a.supplier })
    },
    onSuccess: (_, a) => {
      setEditor(undefined)
      if ("order" in a) {
        setStatus("all")
        setQ("")
        setSkip(0)
      }
      if ("supplier" in a) {
        setKeyword("")
        setDirectory(true)
      }
      if ("action" in a && status === "pending" && page?.data.length === 1)
        setSkip(Math.max(0, skip - 20))
      toast.success(
        "action" in a
          ? a.action === "receive"
            ? "整单已入库，库存已更新"
            : "采购单已作废"
          : "order" in a
            ? "采购单已创建"
            : "remove" in a
              ? "已删除供应商"
              : "供应商已保存",
      )
    },
    onError: handleError.bind(toast.error),
    onSettled: async () => {
      await Promise.all(
        ["suppliers", "purchases", "products", "inventory"].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      )
    },
  })
  const busy = restricted || change.isPending
  function resolve(o: PurchasePublic, action: "cancel" | "receive") {
    const target = warehouses.data?.find((w) => w.id === destination(o.id))
    if (action === "receive" && !target) return toast.error("请先选择入库仓库")
    const text =
      action === "receive"
        ? `确认整单入库到「${target?.name}」？请先核对全部实收数量，入库后无法撤销。`
        : "确定作废采购单？作废后无法收货。"
    if (confirm(`${o.supplier_name} · ${number(o)} · ${yuan(sum(o))}\n${text}`))
      change.mutate({
        action,
        id: o.id,
        warehouse_id: action === "receive" ? target?.id : undefined,
      })
  }
  const editing = typeof editor === "object" ? editor : undefined
  const needSupplier = !list.length
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold">采购管理</h1>
          <p className="text-sm text-muted-foreground mt-1">
            按供应商采购，整单收货后更新商品库库存
          </p>
        </div>
        <Button
          disabled={!suppliers.data || busy}
          onClick={() =>
            setEditor(directory || needSupplier ? "supplier" : "order")
          }
        >
          <Plus />
          {directory || needSupplier ? "新增供应商" : "新建采购单"}
        </Button>
      </div>
      <div className="flex gap-5 border-b">
        {[false, true].map((tab) => (
          <button
            type="button"
            key={String(tab)}
            className={`flex items-center gap-2 text-sm pb-3 border-b-2 ${tab === directory ? "font-semibold border-primary text-primary" : "border-transparent text-muted-foreground"}`}
            onClick={() => setDirectory(tab)}
          >
            {tab ? (
              <>
                <Truck size={16} />
                供应商
              </>
            ) : (
              <>
                <ClipboardList size={16} />
                采购单
              </>
            )}
          </button>
        ))}
      </div>
      {suppliers.isError || (!directory && orders.isError) ? (
        <Button
          onClick={() => {
            suppliers.refetch()
            orders.refetch()
          }}
        >
          加载失败，重试
        </Button>
      ) : directory ? (
        <div className="panel divide-y">
          <div className="p-4">
            <Input
              type="search"
              className="max-w-sm"
              aria-label="搜索供应商"
              placeholder="搜索供应商、联系人或电话"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          {visible.map((s) => (
            <article
              className="p-4 flex flex-wrap justify-between gap-3 items-center"
              key={s.id}
            >
              <div className="min-w-0 break-all">
                <h2 className="font-semibold">{s.name}</h2>
                <p className="text-sm mt-1">
                  {[s.contact, s.phone].filter(Boolean).join(" · ") ||
                    "暂无联系方式"}
                </p>
                <p className="text-sm text-muted-foreground">{s.notes}</p>
                {user?.is_superuser && (
                  <p className="text-xs text-muted-foreground mt-1">
                    维护人 {s.owner_name}
                  </p>
                )}
              </div>
              <div>
                <Button
                  disabled={restricted}
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditor(s)}
                >
                  编辑
                </Button>
                <Button
                  disabled={busy}
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => {
                    if (confirm(`确认删除供应商「${s.name}」？`))
                      change.mutate({ remove: s.id })
                  }}
                >
                  删除
                </Button>
              </div>
            </article>
          ))}
          {!visible.length && (
            <p className="text-center py-14 text-muted-foreground">
              {keyword ? "未找到匹配的供应商" : "请先新增供应商"}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-3 flex-wrap items-center justify-between">
            <div className="flex gap-1 flex-wrap">
              {(Object.keys(states) as Status[]).map((key) => (
                <Button
                  size="sm"
                  variant={key === status ? "default" : "ghost"}
                  key={key}
                  onClick={() => {
                    setStatus(key)
                    setSkip(0)
                  }}
                >
                  {states[key]}{" "}
                  {key === "pending"
                    ? page?.pending
                    : key === "received"
                      ? page?.received
                      : ""}
                </Button>
              ))}
            </div>
            <Input
              className="max-w-sm"
              type="search"
              aria-label="搜索采购单"
              placeholder="搜索单号、供应商、商品或 SKU"
              value={q}
              maxLength={120}
              onChange={(e) => {
                setQ(e.target.value)
                setSkip(0)
              }}
            />
          </div>
          {!page ? (
            <p>加载中…</p>
          ) : !page.count ? (
            <div className="panel text-center py-14 px-4 space-y-3">
              <ClipboardList className="mx-auto size-12 rounded-xl p-2.5 bg-teal-100 text-teal-800" />
              <h2 className="font-semibold">
                {q || status !== "all" ? "未找到匹配的采购单" : "还没有采购单"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {q || status !== "all"
                  ? "试试其他关键词或状态"
                  : needSupplier
                    ? "先添加供货方，再从商品库选择要采购的 SKU。"
                    : "点击「新建采购单」，选择供应商和 SKU。"}
              </p>
            </div>
          ) : (
            page.data.map((o) => {
              const state = o.received_at
                ? "received"
                : o.cancelled_at
                  ? "cancelled"
                  : "pending"
              return (
                <article key={o.id} className="panel overflow-hidden">
                  <header className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-3">
                    <span className="font-mono text-sm">{number(o)}</span>
                    <strong className="break-all">{o.supplier_name}</strong>
                    {user?.is_superuser && (
                      <span className="text-xs text-muted-foreground break-all">
                        维护人{" "}
                        {list.find((s) => s.id === o.supplier_id)?.owner_name ??
                          "…"}
                      </span>
                    )}
                    <span
                      className={`text-xs rounded-full px-2 py-1 ${state === "received" ? "bg-teal-100 text-teal-900" : state === "pending" ? "bg-amber-100 text-amber-900" : "bg-muted text-muted-foreground"}`}
                    >
                      {states[state]}
                    </span>
                    <span className="text-xs text-muted-foreground sm:ml-auto">
                      {date(o.created_at)} 创建
                    </span>
                  </header>
                  <div className="divide-y px-4">
                    {o.lines.map((l) => (
                      <div
                        key={l.code}
                        className="py-3 text-sm flex flex-wrap gap-2 items-center justify-between"
                      >
                        <div className="break-all">
                          {l.product_name} · {l.spec}
                          <p className="font-mono text-xs text-muted-foreground">
                            {l.code}
                          </p>
                        </div>
                        <div className="tabular-nums">
                          {yuan(l.price_cents)} × {l.quantity}{" "}
                          <span className="ml-4 font-medium">
                            {yuan(l.quantity * l.price_cents)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {o.notes && (
                    <p className="px-4 pb-3 text-sm text-muted-foreground break-all">
                      备注 · {o.notes}
                    </p>
                  )}
                  <footer className="border-t px-4 py-3 flex items-center flex-wrap gap-3 text-sm">
                    <span>
                      共 {o.lines.reduce((n, l) => n + l.quantity, 0)} 件 · 合计{" "}
                      <strong className="text-base">{yuan(sum(o))}</strong>
                    </span>
                    {state === "pending" && !restricted ? (
                      <div className="ml-auto flex flex-wrap gap-2 items-center">
                        {warehouses.isError ? (
                          <Button
                            size="sm"
                            onClick={() => warehouses.refetch()}
                          >
                            重试加载仓库
                          </Button>
                        ) : (
                          <label
                            className="flex items-center gap-2"
                            htmlFor={`dest${o.id}`}
                          >
                            入库仓
                            <select
                              id={`dest${o.id}`}
                              className={`${warehouseSelect} max-w-40`}
                              value={destination(o.id) ?? ""}
                              onChange={(e) =>
                                setDestinations({
                                  ...destinations,
                                  [o.id]: e.target.value,
                                })
                              }
                            >
                              {warehouses.data?.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => resolve(o, "cancel")}
                        >
                          作废
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy || !destination(o.id)}
                          onClick={() => resolve(o, "receive")}
                        >
                          确认入库
                        </Button>
                      </div>
                    ) : (
                      <span className="ml-auto text-muted-foreground text-xs">
                        {date(o.received_at || o.cancelled_at || o.created_at)}{" "}
                        {states[state]}{" "}
                        {o.warehouse_id &&
                          warehouses.data?.find((w) => w.id === o.warehouse_id)
                            ?.name}
                      </span>
                    )}
                  </footer>
                </article>
              )
            })
          )}
          {page && (page.count > 20 || skip > 0) && (
            <div className="flex items-center gap-3 justify-end text-sm">
              <Button
                size="sm"
                disabled={!skip}
                onClick={() => setSkip(skip - 20)}
              >
                上一页
              </Button>
              第 {skip / 20 + 1} 页
              <Button
                size="sm"
                disabled={skip + 20 >= page.count}
                onClick={() => setSkip(skip + 20)}
              >
                下一页
              </Button>
            </div>
          )}
        </div>
      )}
      <Dialog
        open={editor !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) setEditor(undefined)
        }}
      >
        {editor === "order" ? (
          <PurchaseEditor
            suppliers={list}
            pending={busy}
            save={(order) => change.mutate({ order })}
          />
        ) : (
          editor && (
            <DialogContent>
              <DialogTitle>{editing ? "编辑供应商" : "新增供应商"}</DialogTitle>
              <DialogDescription>
                供应商和采购商品须属于同一账号。
              </DialogDescription>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  const value = (k: string) => String(form.get(k) ?? "").trim()
                  if (!value("name")) return toast.error("请填写供应商名称")
                  change.mutate({
                    supplier: {
                      name: value("name"),
                      contact: value("contact"),
                      phone: value("phone"),
                      notes: value("notes"),
                    },
                    id: editing?.id,
                  })
                }}
              >
                {(
                  [
                    ["name", "供应商名称", 120],
                    ["contact", "联系人", 100],
                    ["phone", "联系电话", 50],
                    ["notes", "备注", 300],
                  ] as const
                ).map(([key, label, max]) => (
                  <div key={key}>
                    <label htmlFor={key} className="text-sm">
                      {label}
                    </label>
                    <Input
                      id={key}
                      name={key}
                      defaultValue={editing?.[key]}
                      maxLength={max}
                      required={key === "name"}
                    />
                  </div>
                ))}
                <Button disabled={busy}>保存供应商</Button>
              </form>
            </DialogContent>
          )
        )}
      </Dialog>
    </section>
  )
}

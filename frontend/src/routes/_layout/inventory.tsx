import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowRightLeft,
  Boxes,
  Plus,
  TriangleAlert,
  Wallet,
  Warehouse,
} from "lucide-react"
import { type FormEvent, useMemo, useState } from "react"
import { toast } from "sonner"
import {
  InventoryService as api,
  type StockAction,
  type StockRow,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Location, WarehouseTools } from "@/components/WarehouseTools"
import useAuth from "@/hooks/useAuth"
import { useLocked } from "@/hooks/useLocked"
import { useSearchTerm } from "@/hooks/useSearchTerm"
import { useWarehouses, warehouseSelect } from "@/hooks/useWarehouses"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/inventory")({
  component: Inventory,
  head: () => ({ meta: [{ title: "库存管理 · TK-ERP" }] }),
})
const actions = {
  in: "入库",
  out: "出库",
  transfer: "调拨",
  count: "盘点",
  minimum: "安全库存",
}
const kinds: Record<string, string> = {
  in: "手动入库",
  out: "手动出库",
  transfer_in: "调拨入库",
  transfer_out: "调拨出库",
  count: "库存盘点",
  purchase: "采购入库",
  sale: "销售发货",
  return: "销售退货",
}
const money = (c: number) =>
  `¥${(c / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const replenish = (r: StockRow) =>
  r.minimum > 0
    ? Math.max(0, 2 * r.minimum - r.available - (r.incoming ?? 0))
    : 0
const low = (r: StockRow) => r.minimum > 0 && r.available <= r.minimum
type Edit = { kind: keyof typeof actions; row: StockRow; reference: string }
type Change =
  | { move: StockAction }
  | { sku: string; minimum: number }
  | { name: string; id?: string }
const pageSize = 30
// LAN installations may use HTTP, where randomUUID isn't available.
function reference() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("")
}
function Inventory() {
  const restricted = useLocked("inventory")
  const { user } = useAuth()
  const cache = useQueryClient()
  const warehouses = useWarehouses()
  const sites = warehouses.data ?? []
  const [selected, setSelected] = useState("")
  const site = sites.find((w) => w.id === selected) ?? sites[0]
  const warehouse_id = site?.id ?? ""
  const [edit, setEdit] = useState<Edit | "new" | "rename">()
  const [ledger, setLedger] = useState(false)
  const [input, setQ, q, typing] = useSearchTerm()
  const [onlyLow, setOnlyLow] = useState(false)
  const [page, setPage] = useState(0)
  const stock = useQuery({
    queryKey: ["inventory", user?.id, warehouse_id, "stock"],
    enabled: !!warehouse_id,
    queryFn: async () => (await api.balances({ path: { warehouse_id } })).data,
  })
  const log = useQuery({
    queryKey: ["inventory", user?.id, warehouse_id, "history", page, q],
    enabled: !!warehouse_id && ledger && !typing,
    gcTime: 30000,
    queryFn: async ({ signal }) =>
      (
        await api.history({
          signal,
          path: { warehouse_id },
          query: { q, skip: page * pageSize },
        })
      ).data,
  })
  const rows = stock.data ?? []
  const totals = useMemo(() => {
    const sums = {
      quantity: 0,
      value: 0,
      low: 0,
      incoming: 0,
      unassigned: 0,
      need: 0,
      budget: 0,
    }
    for (const r of stock.data ?? []) {
      sums.quantity += r.quantity
      sums.value += r.quantity * r.cost_cents
      sums.incoming += r.incoming ?? 0
      sums.unassigned += r.unassigned ?? 0
      if (low(r)) {
        sums.low++
        const units = replenish(r)
        sums.need += units
        sums.budget += units * r.cost_cents
      }
    }
    return sums
  }, [stock.data])
  const term = input.trim().toLowerCase()
  const filtered =
    ledger || (!onlyLow && !term)
      ? rows
      : rows.filter(
          (r) =>
            (!onlyLow || low(r)) &&
            [
              r.code,
              r.name,
              r.spec,
              r.zone ?? "",
              r.rack ?? "",
              r.bin_code ?? "",
            ].some((v) => v.toLowerCase().includes(term)),
        )
  const change = useMutation({
    mutationFn: async (a: Change) => {
      if ("name" in a)
        return (
          await api.saveWarehouse({
            body: { name: a.name },
            query: { id: a.id },
          })
        ).data.id
      if ("sku" in a)
        await api.setMinimum({
          path: { warehouse_id, variant_id: a.sku },
          query: { minimum: a.minimum },
        })
      else await api.move({ body: a.move })
    },
    onSuccess: (id, a) => {
      setEdit(undefined)
      if (id) {
        setSelected(id)
        setPage(0)
        setOnlyLow(false)
        setLedger(false)
        setQ("")
      }
      toast.success(
        "name" in a
          ? "仓库已保存"
          : "sku" in a
            ? "安全库存已更新"
            : "库存流水已记录",
      )
    },
    onError: (err) => {
      handleError.call(toast.error, err)
      if (typeof edit === "object" && edit.kind !== "minimum")
        setEdit(undefined)
    },
    onSettled: async () => {
      await Promise.all(
        ["inventory", "products", "warehouses"].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      )
    },
  })
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!edit || change.isPending) return
    const form = new FormData(e.currentTarget)
    const value = (k: string) => String(form.get(k) ?? "").trim()
    if (typeof edit === "string") {
      if (!value("name")) return toast.error("请输入仓库名称")
      change.mutate({
        name: value("name"),
        id: edit === "rename" ? warehouse_id : undefined,
      })
      return
    }
    const quantity = Number(value("quantity"))
    if (edit.kind === "minimum")
      change.mutate({ sku: edit.row.id, minimum: quantity })
    else
      change.mutate({
        move: {
          reference: edit.reference,
          kind: edit.kind,
          variant_id: edit.row.id,
          warehouse_id,
          quantity,
          expected: edit.row.quantity,
          notes: value("notes"),
          destination_id: value("target") || null,
        },
      })
  }
  const metrics = [
    {
      title: "在库数量",
      value: `${totals.quantity.toLocaleString()} 件`,
      icon: Boxes,
      tint: "bg-teal-100 text-teal-800",
    },
    {
      title: "库存估值",
      value: money(totals.value),
      icon: Wallet,
      tint: "bg-indigo-100 text-indigo-800",
    },
    {
      title: "低库存 SKU",
      value: totals.low,
      icon: TriangleAlert,
      tint: "bg-amber-100 text-amber-800",
    },
  ]
  const failed = warehouses.isError || stock.isError || (ledger && log.isError)
  const more = ledger ? log.data?.more : filtered.length > (page + 1) * pageSize
  const dialog = typeof edit === "object" ? edit : null
  return (
    <section className="space-y-3 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">库存管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            按仓库查看库存，金额按商品档案当前成本估算
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <Warehouse
            size={18}
            className="hidden sm:block text-muted-foreground"
          />
          <select
            className={`${warehouseSelect} flex-1 w-24 sm:w-auto sm:max-w-44`}
            aria-label="当前仓库"
            value={warehouse_id}
            onChange={(e) => {
              setSelected(e.target.value)
              setPage(0)
              setOnlyLow(false)
            }}
          >
            {sites.map((w) => (
              <option value={w.id} key={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          {user?.is_superuser && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!site}
                onClick={() => setEdit("rename")}
              >
                重命名
              </Button>
              <Button size="sm" onClick={() => setEdit("new")}>
                <Plus />
                新增仓库
              </Button>
            </>
          )}
        </div>
      </header>
      {!ledger && site && (
        <WarehouseTools
          key={warehouse_id}
          warehouse={site.name}
          rows={rows}
          filtered={filtered}
          locked={restricted || change.isPending}
          scan={(row, kind) => setEdit({ row, kind, reference: reference() })}
        />
      )}
      <div className="grid grid-cols-[1fr_1.35fr_1fr] sm:grid-cols-3 gap-2 sm:gap-3">
        {metrics.map((m) => (
          <div
            key={m.title}
            className="panel p-2 sm:p-4 flex justify-between gap-2 items-center"
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm text-muted-foreground">
                {m.title}
              </p>
              <p className="font-semibold text-sm sm:text-xl mt-1 tabular-nums break-all">
                {stock.data ? m.value : "—"}
              </p>
            </div>
            <m.icon
              className={`hidden lg:block p-2 size-10 shrink-0 rounded-xl ${m.tint}`}
            />
          </div>
        ))}
      </div>
      {stock.data && !ledger && (
        <div className="panel p-4 text-sm space-y-1">
          <div className="flex flex-wrap gap-x-5 gap-y-2 font-semibold">
            <span>本仓在途 {totals.incoming} 件</span>
            <span>未分仓采购 {totals.unassigned} 件</span>
            <span>建议补货 {totals.need} 件</span>
            <span>预计成本 {money(totals.budget)}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            可用量达到或低于安全线时，建议补至安全库存的两倍，扣除本仓在途。未分仓采购跨仓共享，请先核对以免重复下单。
          </p>
        </div>
      )}
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap justify-between items-center gap-3 border-b p-4">
          <div className="flex gap-1 flex-wrap">
            {["库存明细", "低库存", "出入库流水"].map((title, i) => (
              <Button
                key={title}
                size="sm"
                variant={
                  (ledger ? 2 : onlyLow ? 1 : 0) === i ? "default" : "ghost"
                }
                onClick={() => {
                  setLedger(i === 2)
                  setOnlyLow(i === 1)
                  setPage(0)
                }}
              >
                {title}
              </Button>
            ))}
          </div>
          <Input
            aria-label="搜索库存"
            type="search"
            placeholder="搜索商品、SKU 或规格"
            maxLength={150}
            value={input}
            className="max-w-xs"
            onChange={(e) => {
              setQ(e.target.value)
              setPage(0)
            }}
          />
        </div>
        {failed ? (
          <Button
            variant="outline"
            className="m-4"
            onClick={() => {
              warehouses.refetch()
              if (warehouse_id) {
                stock.refetch()
                if (ledger) log.refetch()
              }
            }}
          >
            加载失败，重新加载
          </Button>
        ) : !stock.data || (ledger && (typing || !log.data)) ? (
          <p className="p-5">加载中…</p>
        ) : ledger ? (
          <div className="divide-y">
            {log.data?.data.map((l) => (
              <article
                key={l.id}
                className="p-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr] items-center text-sm"
              >
                <div className="break-all">
                  <strong>{l.name}</strong>
                  <p className="text-muted-foreground">
                    {l.code} · {l.spec}
                  </p>
                </div>
                <div className="break-all">
                  {kinds[l.kind]}{" "}
                  <strong
                    className={l.delta < 0 ? "text-amber-700" : "text-teal-600"}
                  >
                    {l.delta > 0 ? "+" : ""}
                    {l.delta} 件
                  </strong>
                  <p className="text-xs text-muted-foreground mt-1">
                    {l.notes}
                  </p>
                </div>
                <div className="text-xs text-muted-foreground sm:text-right break-all">
                  <p>
                    {new Date(l.created_at).toLocaleString("zh-CN", {
                      hour12: false,
                    })}
                  </p>
                  <p className="mt-1">
                    {l.actor} · {l.reference.slice(0, 8).toUpperCase()}
                  </p>
                </div>
              </article>
            ))}
            {!log.data?.data.length && (
              <p className="p-12 text-center text-muted-foreground">
                没有匹配的库存流水
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y">
            {filtered.slice(page * pageSize, (page + 1) * pageSize).map((r) => (
              <article
                key={r.id}
                className="grid gap-3 items-center p-4 xl:grid-cols-[minmax(0,1fr)_1fr_auto]"
              >
                <div className="break-all">
                  <h2 className="font-medium">
                    {r.name} · {r.spec}
                  </h2>
                  <span className="font-mono text-sm text-muted-foreground">
                    {r.code}
                  </span>
                  <Location
                    key={JSON.stringify([
                      warehouse_id,
                      r.zone,
                      r.rack,
                      r.bin_code,
                    ])}
                    site={warehouse_id}
                    row={r}
                    locked={restricted}
                  />
                  {user?.is_superuser && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {r.owner_name}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 items-center text-sm tabular-nums">
                  <div>
                    <p className="text-xs text-muted-foreground">在库</p>
                    <strong className={low(r) ? "text-amber-700" : ""}>
                      {r.quantity} 件
                    </strong>
                    <p className="text-xs whitespace-nowrap">
                      可用 {r.available} · 预占 {r.reserved}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      在途 {r.incoming ?? 0} · 未分仓 {r.unassigned ?? 0}
                    </p>
                    {low(r) && (
                      <span className="text-xs ml-1 text-amber-700">
                        {replenish(r)
                          ? `需补货 · 建议补 ${replenish(r)} 件`
                          : "在途可覆盖"}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">估值</p>
                    {money(r.quantity * r.cost_cents)}
                  </div>
                  <button
                    type="button"
                    disabled={restricted}
                    className="text-left hover:text-primary underline underline-offset-4"
                    onClick={() =>
                      setEdit({
                        row: r,
                        kind: "minimum",
                        reference: reference(),
                      })
                    }
                  >
                    安全库存 {r.minimum || "未设置"}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(["in", "out", "transfer", "count"] as const).map((kind) => (
                    <Button
                      key={kind}
                      size="sm"
                      variant={kind === "in" ? "default" : "outline"}
                      disabled={
                        restricted ||
                        change.isPending ||
                        ((kind === "out" || kind === "transfer") &&
                          !r.available)
                      }
                      onClick={() =>
                        setEdit({ row: r, kind, reference: reference() })
                      }
                    >
                      {kind === "transfer" && <ArrowRightLeft />}
                      {actions[kind]}
                    </Button>
                  ))}
                </div>
              </article>
            ))}
            {!filtered.length && (
              <div className="text-center px-5 py-14 space-y-3">
                <Boxes className="mx-auto bg-teal-100 text-teal-800 p-3 rounded-xl size-12" />
                <p>
                  {q
                    ? "没有匹配的 SKU"
                    : onlyLow
                      ? "当前仓库暂无低库存预警"
                      : "先在商品库创建 SKU"}
                </p>
                {onlyLow ? (
                  <p className="text-sm text-muted-foreground">
                    设置安全库存后，数量达到或低于阈值时会在这里显示。
                  </p>
                ) : (
                  !rows.length && (
                    <Link
                      to="/products"
                      className="text-primary text-sm underline"
                    >
                      前往商品库
                    </Link>
                  )
                )}
              </div>
            )}
          </div>
        )}
        {(more || page > 0) && (
          <div className="border-t flex gap-3 justify-end items-center p-3 text-sm">
            <Button
              size="sm"
              variant="outline"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </Button>
            第 {page + 1} 页
            <Button
              size="sm"
              variant="outline"
              disabled={!more}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        )}
      </div>
      <Dialog
        open={!!edit}
        onOpenChange={(open) => {
          if (!open && !change.isPending) setEdit(undefined)
        }}
      >
        {edit && (
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogTitle>
              {dialog
                ? actions[dialog.kind]
                : edit === "new"
                  ? "新增仓库"
                  : "重命名仓库"}
            </DialogTitle>
            <DialogDescription className="break-all">
              {dialog
                ? `${site?.name} · ${dialog.row.name} · ${dialog.row.code} · ${dialog.row.spec} · 账面 ${dialog.row.quantity} 件 · 可用 ${dialog.row.available} 件`
                : "全团队共用仓库名称，成员只能操作自己的商品。"}
            </DialogDescription>
            <form className="space-y-4 text-sm" onSubmit={submit}>
              {dialog ? (
                <>
                  {dialog.kind === "transfer" && (
                    <div>
                      <label htmlFor="target">目标仓库</label>
                      <select
                        id="target"
                        className={`${warehouseSelect} w-full`}
                        name="target"
                        required
                        defaultValue=""
                      >
                        <option value="">选择目标仓库</option>
                        {sites
                          .filter((w) => w.id !== warehouse_id)
                          .map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                      </select>
                      {sites.length < 2 && (
                        <p className="text-amber-700 mt-1">
                          请先由管理员新增目标仓库
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <label htmlFor="quantity">
                      {dialog.kind === "count"
                        ? "实盘数量"
                        : dialog.kind === "minimum"
                          ? "安全库存数量"
                          : "操作数量"}
                    </label>
                    <Input
                      id="quantity"
                      name="quantity"
                      type="number"
                      step={1}
                      required
                      min={["count", "minimum"].includes(dialog.kind) ? 0 : 1}
                      max={
                        ["transfer", "out"].includes(dialog.kind)
                          ? Math.min(1000000000, dialog.row.available)
                          : 1000000000
                      }
                      defaultValue={
                        dialog.kind === "minimum"
                          ? dialog.row.minimum
                          : undefined
                      }
                    />
                  </div>
                  {dialog.kind === "minimum" ? (
                    <p>可用数量小于或等于此值时预警。设为 0 关闭。</p>
                  ) : (
                    <>
                      {dialog.kind === "count" && (
                        <p>填写实际总数，系统会记录与账面数量的差额。</p>
                      )}
                      <Input
                        aria-label="操作备注"
                        placeholder="操作备注（选填）"
                        name="notes"
                        maxLength={200}
                      />
                    </>
                  )}
                </>
              ) : (
                <div>
                  <label htmlFor="name">仓库名称</label>
                  <Input
                    id="name"
                    name="name"
                    maxLength={80}
                    pattern=".*\S.*"
                    required
                    defaultValue={edit === "rename" ? site?.name : ""}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={change.isPending}
                  onClick={() => setEdit(undefined)}
                >
                  取消
                </Button>
                <Button
                  disabled={
                    change.isPending ||
                    (dialog?.kind === "transfer" && sites.length < 2)
                  }
                >
                  {dialog ? `确认${actions[dialog.kind]}` : "保存仓库"}
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}

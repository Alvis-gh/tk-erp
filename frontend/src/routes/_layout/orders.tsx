import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import {
  type OrderAction,
  type OrderBatch,
  OrdersService,
  type SalePublic,
} from "@/client"
import { amount, cents, Editor, labels } from "@/components/Orders/Editor"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useDirectoryContext } from "@/components/Workspace"
import { useWarehouses } from "@/hooks/useWarehouses"
import { handleError } from "@/utils"
export const Route = createFileRoute("/_layout/orders")({
  component: Orders,
  head: () => ({ meta: [{ title: "销售订单 · TK-ERP" }] }),
})
const states: Record<string, string> = {
  pending: "待发货",
  shipped: "已发货",
  delivered: "已签收",
  refunded: "已退款",
  returned: "已退货",
  cancelled: "已取消",
}
type Act = OrderAction["action"]
const actions: Record<Act, string> = {
  ship: "发货",
  deliver: "签收",
  refund: "仅退款",
  return: "退货入库",
  fees: "修改费用",
  cancel: "取消订单",
}
const allowed: Record<string, Act[]> = {
  pending: ["ship", "fees", "cancel"],
  shipped: ["deliver", "refund", "return", "fees"],
  delivered: ["refund", "return", "fees"],
  refunded: ["return", "fees"],
  returned: ["fees"],
}
const hints = {
  ship: "发货后将扣减预占库存。",
  deliver: "请核对物流信息后标记签收。",
  refund: "仅登记退款，不回补库存。每单只能登记一次退款。",
  return: "确认整单已退回原仓。已登记的退款不会重复计算。",
  fees: "按人民币填写，保存后重新计算利润。",
  cancel: "取消后释放预占库存，不能恢复。",
}
type Edit = { sale: SalePublic; action: Act }
function Change({
  edit: { sale, action },
  save,
  pending,
}: {
  edit: Edit
  save: (body: OrderAction) => void
  pending: boolean
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const get = (k: string) => String(fields.get(k) ?? "").trim()
    save({
      action,
      carrier: get("carrier"),
      tracking: get("tracking"),
      reason: get("reason"),
      refund_cents: cents(get("refund")),
      ...(action === "fees"
        ? {
            fee_cents: cents(get("fee")),
            shipping_cents: cents(get("shipping")),
          }
        : {}),
    })
  }
  return (
    <DialogContent>
      <DialogTitle>
        {actions[action]} · {sale.number}
      </DialogTitle>
      <DialogDescription>
        {sale.mode === "simulation"
          ? "模拟操作，不改变实际库存和报表。"
          : hints[action]}{" "}
        本地登记，不会通知平台或实际打款。
      </DialogDescription>
      <form onSubmit={submit} className="space-y-4 text-sm">
        {action === "ship" && (
          <>
            <label htmlFor="act-carrier" className="block">
              物流商
              <Input required id="act-carrier" name="carrier" maxLength={80} />
            </label>
            <label htmlFor="act-tracking" className="block">
              运单号
              <Input
                required
                id="act-tracking"
                name="tracking"
                maxLength={100}
              />
            </label>
          </>
        )}
        {action === "fees" && (
          <>
            <label htmlFor="act-fee" className="block">
              平台费（元）
              <Input
                id="act-fee"
                name="fee"
                required
                min="0"
                step=".01"
                type="number"
                defaultValue={amount(sale.fee_cents)}
              />
            </label>
            <label htmlFor="act-shipping" className="block">
              运费（元）
              <Input
                id="act-shipping"
                name="shipping"
                required
                min="0"
                step=".01"
                type="number"
                defaultValue={amount(sale.shipping_cents)}
              />
            </label>
          </>
        )}
        {(action === "refund" || action === "return") && !sale.refund_cents && (
          <label htmlFor="act-refund" className="block">
            退款金额（{sale.currency}）
            <Input
              id="act-refund"
              name="refund"
              required
              type="number"
              step=".01"
              min=".01"
              max={amount(sale.amount_cents)}
              defaultValue={amount(sale.amount_cents)}
            />
          </label>
        )}
        {["cancel", "refund", "return"].includes(action) && (
          <label htmlFor="act-reason" className="block">
            原因
            <Input id="act-reason" name="reason" required maxLength={200} />
          </label>
        )}
        <Button disabled={pending}>确认{actions[action]}</Button>
      </form>
    </DialogContent>
  )
}
function Orders() {
  const { current, user, select, all } = useDirectoryContext()
  const sites = useWarehouses()
  const [q, search] = useState("")
  const [status, filter] = useState("")
  const [offset, setOffset] = useState({ id: current?.id, n: 0 })
  const skip = offset.id === current?.id ? offset.n : 0
  const page = (n: number) => setOffset({ id: current?.id, n })
  const [mode, setMode] = useState<OrderBatch["mode"]>()
  const [edit, setEdit] = useState<Edit>()
  const cache = useQueryClient()
  const result = useQuery({
    queryKey: ["orders", user?.id, current?.id, q, status, skip],
    queryFn: async () =>
      (
        await OrdersService.listOrders({
          query: { shop_id: current?.id, q, status, skip },
        })
      ).data,
  })
  const save = useMutation({
    mutationFn: async (
      data: OrderBatch | { id: string; body: OrderAction },
    ) => {
      if ("orders" in data)
        return (await OrdersService.createOrders({ body: data })).data.message
      await OrdersService.act({ path: { id: data.id }, body: data.body })
      return "订单已更新"
    },
    onError: handleError.bind(toast.error),
    onSuccess: (msg, data) => {
      toast.success(msg)
      setMode(undefined)
      setEdit(undefined)
      if ("orders" in data) {
        search("")
        filter("")
        page(0)
        if (current) select(data.shop_id)
      } else if (skip && result.data?.data.length === 1) page(skip - 20)
      for (const key of ["orders", "inventory", "products", "reports"])
        cache.invalidateQueries({ queryKey: [key] })
    },
  })
  const count = result.data?.count ?? 0
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">销售订单</h1>
          <p className="text-sm text-muted-foreground">
            共 {count} 单 · 本地管理，尚未连接平台
          </p>
        </div>
        {!user?.read_only && (
          <div className="flex flex-wrap gap-2">
            {(["simulation", "excel", "manual"] as const).map((m) => (
              <Button
                key={m}
                variant={m === "manual" ? "default" : "outline"}
                onClick={() => setMode(m)}
              >
                {labels[m]}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className="panel flex flex-wrap items-center gap-2 p-3">
        {Object.entries({
          "": "全部",
          pending: "待发货",
          shipped: "已发货",
          delivered: "已签收",
          aftersales: "售后",
          cancelled: "已取消",
          simulation: "模拟",
        }).map(([k, v]) => (
          <Button
            size="sm"
            key={k}
            variant={k === status ? "secondary" : "ghost"}
            aria-pressed={status === k}
            onClick={() => {
              filter(k)
              page(0)
            }}
          >
            {v}
          </Button>
        ))}
        <Input
          className="ml-auto sm:max-w-xs"
          placeholder="订单号、运单号、SKU 或商品"
          aria-label="搜索订单"
          maxLength={120}
          value={q}
          onChange={(e) => {
            search(e.target.value)
            page(0)
          }}
        />
      </div>
      {result.isPending ? (
        <p>正在加载订单…</p>
      ) : result.isError ? (
        <Button onClick={() => result.refetch()}>重新加载订单</Button>
      ) : !count ? (
        <div className="panel p-10 text-center text-sm">
          {q || status ? (
            "没有符合条件的订单"
          ) : (
            <>
              还没有订单。先登记
              <Link to="/shops" className="underline">
                本地店铺
              </Link>
              和
              <Link to="/products" className="underline">
                商品
              </Link>
              ，即可创建模拟单。正式录单请先入库。
            </>
          )}
        </div>
      ) : (
        result.data.data.map((s) => (
          <article
            className="panel space-y-3 p-4 text-sm break-words"
            key={s.id}
          >
            <header className="flex flex-wrap items-center gap-3">
              <span className="rounded bg-secondary px-2 py-1 font-medium">
                {states[s.status]}
              </span>
              {s.mode === "simulation" && (
                <strong className="text-amber-600">模拟</strong>
              )}
              <strong className="break-all">{s.number}</strong>
              {all.find((v) => v.id === s.shop_id)?.name} ·{" "}
              {sites.data?.find((v) => v.id === s.warehouse_id)?.name}
              <time className="ml-auto text-muted-foreground">
                {new Date(s.created_at).toLocaleString("zh-CN")}
              </time>
            </header>
            <div className="flex flex-wrap justify-between gap-3 border-y py-3">
              <div>
                {s.lines.map((l) => (
                  <p key={l.code}>
                    {l.name} · {l.spec}{" "}
                    <span className="text-muted-foreground">
                      {l.code} · {amount(l.price_cents)} × {l.quantity}
                    </span>
                  </p>
                ))}
                {s.tracking && (
                  <p className="mt-2">
                    {s.carrier} · {s.tracking}
                  </p>
                )}
              </div>
              <div className="text-right">
                <strong className="text-base">
                  {s.currency} {amount(s.amount_cents)}
                </strong>
                {s.refund_cents > 0 && <p>已退 {amount(s.refund_cents)}</p>}
                {s.status !== "cancelled" && (
                  <p>
                    {s.status === "pending" ? "预计利润" : "利润"} ¥
                    {amount(s.profit_cny)}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {!user?.read_only &&
                allowed[s.status]?.map((a) => (
                  <Button
                    key={a}
                    size="sm"
                    variant={a === "ship" ? "default" : "outline"}
                    onClick={() => setEdit({ sale: s, action: a })}
                  >
                    {actions[a]}
                  </Button>
                ))}
            </div>
            <details>
              <summary className="cursor-pointer text-muted-foreground">
                收支明细与操作记录
              </summary>
              <p className="py-2">
                汇率 {s.rate_e8 / 1e8} · 净销售 ¥{amount(s.revenue_cny)} · 成本
                ¥{amount(s.cost_cny)} · 平台费 ¥{amount(s.fee_cents)} · 运费 ¥
                {amount(s.shipping_cents)}
              </p>
              {s.events.map((e) => (
                <p className="border-l pl-3 py-1" key={e.id}>
                  {new Date(e.created_at ?? "").toLocaleString("zh-CN")} ·{" "}
                  {actions[e.action as Act] ?? "创建订单"} {e.note}
                </p>
              ))}
            </details>
          </article>
        ))
      )}
      {count > 20 && (
        <div className="flex justify-end gap-2">
          <Button disabled={!skip} onClick={() => page(skip - 20)}>
            上一页
          </Button>
          <Button disabled={skip + 20 >= count} onClick={() => page(skip + 20)}>
            下一页
          </Button>
        </div>
      )}
      <Dialog
        open={!!mode || !!edit}
        onOpenChange={(open) => {
          if (!open && !save.isPending) {
            setMode(undefined)
            setEdit(undefined)
          }
        }}
      >
        {mode ? (
          <Editor
            mode={mode}
            pending={save.isPending}
            save={(data) => save.mutate(data)}
          />
        ) : edit ? (
          <Change
            edit={edit}
            pending={save.isPending}
            save={(body) => save.mutate({ body, id: edit.sale.id })}
          />
        ) : null}
      </Dialog>
    </div>
  )
}

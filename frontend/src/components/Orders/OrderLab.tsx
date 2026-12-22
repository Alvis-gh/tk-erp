import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import {
  type LabCommand,
  type LabOrder,
  OrdersService,
  type ordersReadLabData,
} from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLocked } from "@/hooks/useLocked"
import { extractErrorMessage } from "@/utils"
import { LabPacking } from "./LabPacking"

type Market = ordersReadLabData["path"]["market"]
const markets: Record<Market, string> = {
  MY: "马来西亚",
  TH: "泰国",
  PH: "菲律宾",
  VN: "越南",
  SG: "新加坡",
  ID: "印度尼西亚",
}
const states: Record<LabOrder["state"], string> = {
  unpaid: "待付款",
  unmatched: "待配对",
  short: "缺货",
  ready: "待发货",
  shipped: "运输中",
  delivered: "已签收",
  cancelled: "已取消",
  review: "待审核",
  returning: "待寄回",
  in_transit: "退货在途",
  refunded: "仅退款完成",
  returned: "退货退款完成",
}
const groups = {
  全部: Object.keys(states),
  异常: ["unmatched", "short"],
  待发货: ["ready"],
  物流: ["shipped", "delivered"],
  售后: ["review", "returning", "in_transit", "refunded", "returned"],
}
const providers: Record<string, string> = {
  "1001": "演练快递 A",
  "1002": "演练快递 B",
}
const lineStyle = "h-9 rounded-md border px-2 bg-background max-w-full"
const time = (date?: string | null) =>
  date ? new Date(date).toLocaleString("zh-CN", { hour12: false }) : "尚未同步"

export function OrderLab({ userId }: { userId?: string }) {
  const [market, select] = useState<Market>("MY")
  const [open, set] = useState(false)
  return (
    <details
      className="panel text-sm"
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary className="p-4 cursor-pointer font-semibold">
        TikTok Shop 订单演练 · 同步、物流与售后
      </summary>
      {open && userId && (
        <div className="p-4 pt-0 space-y-3">
          <div className="flex flex-wrap gap-3 items-center">
            <select
              className={lineStyle}
              aria-label="订单演练站点"
              value={market}
              onChange={(e) => select(e.target.value as Market)}
            >
              {Object.entries(markets).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <p className="text-muted-foreground text-xs">
              独立模拟店，按账号与站点保存。请使用虚构运单号。不会扣减正式库存、通知平台或打款。
            </p>
          </div>
          <Workspace market={market} userId={userId} key={userId + market} />
        </div>
      )}
    </details>
  )
}

function Workspace({ market, userId }: { market: Market; userId: string }) {
  const cache = useQueryClient()
  const key = ["order-lab", userId, market]
  const locked = useLocked("orders")
  const [auto, setAuto] = useState(false)
  const [filter, choose] = useState<keyof typeof groups>("全部")
  const [term, search] = useState("")
  const path = { market }
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await OrdersService.readLab({ path })).data,
    refetchOnWindowFocus: false,
  })
  const state = query.data?.state
  const mutation = useMutation({
    mutationFn: async (body: LabCommand) =>
      (
        await OrdersService.runLab({
          path,
          body: { ...body, revision: state?.revision },
        })
      ).data,
    retry: false,
    onSuccess: (data, body) => {
      cache.setQueryData(key, data)
      if (body.action === "reset") {
        setAuto(false)
        choose("全部")
        search("")
      }
    },
    onError: () => {
      setAuto(false)
      cache.invalidateQueries({ queryKey: key })
    },
  })
  const disabled = locked || mutation.isPending || query.isFetching || !state
  const orders = Object.values(state?.orders ?? {})
  const waiting =
    5 +
    (state?.generated ?? 0) -
    orders.filter((o) => !o.id.includes("-") && o.id !== "91001").length
  const { refetch } = query
  const { mutate } = mutation
  useEffect(() => {
    if (!auto || disabled) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      // Idle checks should not rewrite the snapshot and audit log every 30s.
      if (waiting > 0) mutate({ action: "sync" })
      else void refetch()
    }, 30000)
    return () => window.clearInterval(timer)
  }, [auto, disabled, mutate, waiting, refetch])
  if (query.isError)
    return <Button onClick={() => query.refetch()}>读取失败，重新加载</Button>
  if (!state || !query.data) return <p>正在读取演练进度…</p>
  const visible = orders.filter(
    (o) =>
      groups[filter].includes(o.state) &&
      [o.id, o.tracking, o.return_tracking, o.sku, o.seller_sku].some((x) =>
        x?.toLowerCase().includes(term.trim().toLowerCase()),
      ),
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => mutate({ action: "sync" })}>
          同步模拟订单
        </Button>
        <Button
          disabled={disabled || (state.generated ?? 0) >= 20}
          variant="outline"
          onClick={() => mutate({ action: "generate" })}
        >
          模拟买家下单
        </Button>
        {!state.multi && (
          <Button
            variant="outline"
            disabled={disabled}
            onClick={() => mutate({ action: "multi" })}
          >
            导入多 SKU 样例
          </Button>
        )}
        <label className="flex gap-2 items-center">
          <input
            type="checkbox"
            checked={auto}
            disabled={locked}
            onChange={(e) => setAuto(e.target.checked)}
          />
          展开时每 30 秒同步
        </label>
        <Button
          className="sm:ml-auto"
          disabled={disabled}
          variant="ghost"
          onClick={() => {
            if (
              window.confirm(
                "清空当前站点的模拟订单、物流、售后及配对，恢复模拟库存？",
              )
            )
              mutate({ action: "reset" })
          }}
        >
          重置本站演练
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        上次同步 {time(state.last_sync)} · 平台待拉取 {waiting} 单 ·{" "}
        {locked
          ? "仅可查看"
          : mutation.isPending
            ? "处理中…"
            : mutation.data?.message ||
              (state.last_sync
                ? "已保存演练进度"
                : "首次同步将导入 5 笔示例订单")}
      </p>
      {mutation.error && (
        <p role="alert" className="text-amber-700">
          {extractErrorMessage(mutation.error)}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(state.stock ?? {}).map(([sku, count]) => (
          <div
            className="rounded-lg bg-teal-50 dark:bg-teal-950 p-3 flex flex-wrap justify-between gap-2"
            key={sku}
          >
            <strong>{sku}</strong>
            <span>
              在库 {count} · 预占 {count - query.data.available[sku]} · 可用{" "}
              {query.data.available[sku]}
            </span>
          </div>
        ))}
      </div>
      <LabPacking
        key={orders.map((o) => o.id + o.state + o.package_id).join(",")}
        orders={orders}
        send={mutate}
        disabled={disabled}
      />
      <div className="flex gap-2 items-center flex-wrap">
        {(Object.keys(groups) as (keyof typeof groups)[]).map((k) => (
          <Button
            size="sm"
            variant={filter === k ? "secondary" : "ghost"}
            key={k}
            onClick={() => choose(k)}
          >
            {k} {orders.filter((o) => groups[k].includes(o.state)).length}
          </Button>
        ))}
        <Input
          className="sm:ml-auto sm:w-60"
          aria-label="搜索演练订单"
          placeholder="订单号、编码或运单号"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="max-h-[65vh] overflow-auto divide-y">
        {visible.map((row) => (
          <OrderRow
            key={row.id + row.state + row.package_id + row.quantity}
            orders={orders}
            order={row}
            disabled={disabled}
            send={mutate}
          />
        ))}
        {!visible.length && (
          <p className="py-4 text-muted-foreground">
            {orders.length
              ? "没有匹配的模拟订单"
              : "点击「同步模拟订单」，查看待发货、缺货、待配对和未付款订单。"}
          </p>
        )}
      </div>
    </>
  )
}

function OrderRow({
  order: o,
  orders,
  disabled,
  send,
}: {
  orders: LabOrder[]
  order: LabOrder
  disabled: boolean
  send: (body: LabCommand) => void
}) {
  const remaining = o.quantity - (o.refunded_units ?? 0)
  const [units, setUnits] = useState(remaining)
  const [target, setTarget] = useState("")
  const members = orders.filter(
    (x) => x.package_id === o.package_id && x.state !== "cancelled",
  )
  const ready = members.every((x) => x.state === "ready")
  const options = orders.filter(
    (x) =>
      x.buyer === o.buyer &&
      x.state === "ready" &&
      x.package_id !== o.package_id &&
      !orders.some(
        (y) =>
          y.package_id === x.package_id &&
          !["ready", "cancelled"].includes(y.state),
      ),
  )
  const [tracking, track] = useState("")
  const [reason, note] = useState("")
  const [sku, map] = useState("DEMO-CUP-BLUE")
  const [provider, change] = useState<LabCommand["provider"]>("1001")
  function button(
    action: LabCommand["action"],
    title: string,
    inactive = false,
  ) {
    return (
      <Button
        type="button"
        size="sm"
        variant={
          action === "cancel" || action === "reject" ? "outline" : "default"
        }
        disabled={inactive}
        onClick={() =>
          send({
            action,
            order_id: o.id,
            units:
              action === "return" || action === "refund" ? units : undefined,
            merge_with: target,
            provider,
            tracking: tracking.trim(),
            reason: reason.trim(),
            mapped_sku: sku,
          })
        }
      >
        {title}
      </Button>
    )
  }
  return (
    <section aria-label={`模拟订单 ${o.id}`} className="py-4 space-y-2">
      <div className="flex flex-wrap gap-2 items-center">
        <strong>#{o.id}</strong>
        <span className="rounded bg-muted px-2 py-1">{states[o.state]}</span>
        <span>
          {o.seller_sku}
          {o.sku && o.sku !== o.seller_sku ? ` → ${o.sku}` : ""} × {o.quantity}
        </span>
        <strong className="sm:ml-auto">
          {o.currency} {o.amount}
        </strong>
      </div>
      <p className="text-xs text-muted-foreground">
        包裹 {o.package_id} · 模拟收件人 {o.buyer} · {members.length} 行
        {!!o.pending &&
          ` · 本次申请 ${o.pending} 件 · ${o.currency} ${o.pending_amount}`}
        {!!o.refunded_units &&
          ` · 累计已退 ${o.refunded_units} 件，入库 ${o.returned_units} 件`}
        {o.return_tracking && ` · 退货运单 ${o.return_tracking}`}
        {o.tracking && ` · ${providers[o.provider ?? ""]} · ${o.tracking}`}
        {o.request &&
          ` · ${o.request === "return" ? "退货退款" : "仅退款"} · ${o.reason}`}
        {o.refund !== "0" && ` · 已退 ${o.currency} ${o.refund}`}
      </p>
      <fieldset
        className="flex gap-2 flex-wrap items-center"
        disabled={disabled}
      >
        {o.state === "unpaid" && button("pay", "模拟付款")}
        {o.state === "unmatched" && (
          <>
            <select
              className={lineStyle}
              aria-label="配对模拟 SKU"
              value={sku}
              onChange={(e) => map(e.target.value)}
            >
              <option>DEMO-CUP-BLUE</option>
              <option>DEMO-BAG</option>
            </select>
            {button("map", "确认配对")}
          </>
        )}
        {o.state === "short" && button("restock", "模拟补足缺口")}
        {o.state === "ready" && (
          <select
            className={lineStyle}
            aria-label="模拟物流商"
            value={provider}
            onChange={(e) => change(e.target.value as LabCommand["provider"])}
          >
            {Object.entries(providers).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        )}
        {(o.state === "ready" || o.state === "returning") && (
          <Input
            className="sm:w-48"
            aria-label="模拟运单号"
            placeholder="运单号（字母数字或 -）"
            maxLength={48}
            value={tracking}
            onChange={(e) => track(e.target.value)}
          />
        )}
        {o.state === "ready" && (
          <>
            {ready ? (
              button(
                "ship",
                members.length > 1 ? "整包模拟发货" : "模拟发货",
                !tracking.trim(),
              )
            ) : (
              <span>同包有未就绪商品，请拆包或先处理异常</span>
            )}
            {(members.length > 1 || o.quantity > 1) &&
              button("split", members.length > 1 ? "拆出本行" : "拆出一件")}
            {ready && options.length > 0 && (
              <>
                <select
                  aria-label="合包目标"
                  className={lineStyle}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">同收件人订单</option>
                  {options.map((x) => (
                    <option key={x.id} value={x.id}>
                      #{x.id}
                    </option>
                  ))}
                </select>
                {button("merge", "合包", !options.some((x) => x.id === target))}
              </>
            )}
          </>
        )}
        {["unpaid", "ready", "short", "unmatched"].includes(o.state) &&
          button("cancel", "取消模拟单")}
        {o.state === "shipped" && button("deliver", "模拟签收")}
        {(o.state === "delivered" || o.state === "review") && (
          <Input
            className="sm:w-60"
            aria-label="模拟售后原因"
            placeholder={
              o.state === "review" ? "拒绝时填写原因" : "申请原因（按件退款）"
            }
            value={reason}
            onChange={(e) => note(e.target.value)}
            maxLength={120}
          />
        )}
        {o.state === "delivered" && (
          <>
            <label>
              本次退款件数{" "}
              <select
                className={lineStyle}
                value={units}
                onChange={(e) => setUnits(Number(e.target.value))}
              >
                {Array.from({ length: remaining }, (_, i) => (
                  <option key={i + 1}>{i + 1}</option>
                ))}
              </select>
            </label>
            {button("refund", "申请仅退款", !reason.trim())}
            {button("return", "申请退货退款", !reason.trim())}
          </>
        )}
        {o.state === "review" && (
          <>
            {button(
              "approve",
              o.request === "return"
                ? "同意退货"
                : (o.pending || o.quantity) < o.quantity
                  ? "同意部分退款"
                  : "同意全额退款",
            )}
            {button("reject", "拒绝申请", !reason.trim())}
          </>
        )}
        {o.state === "returning" &&
          button("send_back", "模拟寄回", !tracking.trim())}
        {o.state === "in_transit" && button("receive", "验收入库并退款")}
      </fieldset>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          操作记录（{o.events?.length}）
        </summary>
        {o.events?.map((event, i) => (
          <p className="mt-1" key={event.at + String(i)}>
            {time(event.at)} · {event.message}
          </p>
        ))}
      </details>
    </section>
  )
}

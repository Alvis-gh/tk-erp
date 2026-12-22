import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { OrdersService } from "@/client"
import { amount } from "./Orders/Editor"
import { Button } from "./ui/button"
import { useDirectoryContext } from "./Workspace"

export function Overview() {
  const { current, user } = useDirectoryContext()
  const [days, change] = useState(7)
  const day = (i: number) =>
    new Date(Date.now() + 28800000 - 86400000 * i).toISOString().slice(0, 10)
  const start = day(days - 1),
    end = day(0)
  const query = useQuery({
    queryKey: ["reports", user?.id, current?.id, start, end],
    queryFn: async () =>
      (
        await OrdersService.report({
          query: { shop_id: current?.id, start, end },
        })
      ).data,
  })
  const pending = useQuery({
    queryKey: ["orders", "todo", user?.id, current?.id],
    queryFn: async () =>
      (
        await OrdersService.listOrders({
          query: { status: "pending", shop_id: current?.id },
        })
      ).data.count,
  })
  const data = query.data
  if (!data)
    return query.isError ? (
      <Button onClick={() => query.refetch()}>重试加载经营数据</Button>
    ) : (
      <p>汇总经营数据…</p>
    )
  const series = Array.from({ length: days }, (_, i) => {
    const date = day(days - i - 1)
    return { date, value: data.by_day.find((x) => x.name === date)?.sales ?? 0 }
  })
  const max = Math.max(...series.map((x) => x.value), 1)
  const t = data.totals
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr] text-sm">
      <section className="panel p-5 space-y-5 min-w-0">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">销售趋势</h2>
          <div>
            {[7, 30].map((n) => (
              <Button
                key={n}
                size="sm"
                variant={days === n ? "secondary" : "ghost"}
                onClick={() => change(n)}
              >
                近 {n} 天
              </Button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ["销售额", `¥${amount(t.sales ?? 0)}`],
            ["利润", `¥${amount(t.profit ?? 0)}`],
            ["已发货订单", t.orders],
            ["净销量", data.units],
          ].map(([label, v]) => (
            <div key={label}>
              <span className="text-muted-foreground">{label}</span>
              <p className="text-lg font-bold break-all">{v}</p>
            </div>
          ))}
        </div>
        <div className="h-32 flex items-end gap-1 border-b relative">
          {series.map(({ date, value }) => (
            <div
              key={date}
              className="flex-1 rounded-t bg-teal-600 hover:bg-teal-400"
              style={{ height: `${Math.max(1, (100 * value) / max)}%` }}
              title={`${date} ¥${amount(value)}`}
            />
          ))}
          {!t.orders && (
            <p className="absolute inset-0 grid place-items-center text-muted-foreground">
              暂无正式发货数据
            </p>
          )}
        </div>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{start}</span>
          <Link to="/reports" className="text-primary">
            查看经营报表 →
          </Link>
          <span>{end}</span>
        </div>
      </section>
      <section className="panel p-5 space-y-4">
        <h2 className="font-semibold">运营待办</h2>
        <Link
          className="flex justify-between border-b pb-3"
          to="/orders"
          search={{ status: "pending" }}
        >
          全部待发货（含模拟）<strong>{pending.data ?? "—"} →</strong>
        </Link>
        <Link
          to="/orders"
          search={{ status: `unsettled${days}` }}
          className="flex justify-between border-b pb-3"
        >
          本期未核回款<strong>{(t.orders ?? 0) - (t.settled ?? 0)} →</strong>
        </Link>
        <Link to="/inventory" className="block text-primary">
          检查分仓安全库存 →
        </Link>
        <Link to="/studio" className="block text-primary">
          选品与跨境定价 →
        </Link>
        <p className="text-xs text-muted-foreground">
          收支按北京时间下单日统计，不含取消单与模拟单。
        </p>
      </section>
    </div>
  )
}

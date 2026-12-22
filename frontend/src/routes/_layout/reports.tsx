import { useQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { OrdersService, type Totals } from "@/client"
import { amount, download } from "@/components/Orders/Editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useDirectoryContext } from "@/components/Workspace"
export const Route = createFileRoute("/_layout/reports")({
  component: Reports,
  head: () => ({ meta: [{ title: "经营报表 · TK-ERP" }] }),
})
const date = (back = 0) =>
  new Date(Date.now() + 28800000 - back * 86400000).toISOString().slice(0, 10)
const dimensions = { by_day: "日期", by_shop: "店铺", by_currency: "原币种" }
const expenses = {
  creator: "达人佣金",
  ads: "广告费",
  packaging: "包装费",
  inbound: "头程费",
  other: "其他费用",
}
const values = (v: Totals) => [
  v.orders ?? 0,
  ...[
    v.sales,
    v.refunds,
    v.cost,
    v.fees,
    v.shipping,
    v.extra,
    v.difference,
    v.profit,
  ].map((x) => amount(x ?? 0)),
  v.losses ?? 0,
  amount(v.loss_amount ?? 0),
  ...Object.keys(expenses).map((k) => amount(v.breakdown?.[k] ?? 0)),
]
const quote = (s: string) =>
  `"${/^\s*[=+@－＋＝＠-]|^[\t\r\n]/.test(s) ? "'" : ""}${s.replace(/"/g, '""')}"`
function Reports() {
  const { current, user } = useDirectoryContext()
  const [start, setStart] = useState(() => date(29))
  const [end, setEnd] = useState(() => date())
  const [dimension, setDimension] = useState<keyof typeof dimensions>("by_day")
  const valid =
    !!start &&
    !!end &&
    start <= end &&
    Date.parse(end) - Date.parse(start) <= 365 * 86400000
  const result = useQuery({
    queryKey: ["reports", user?.id, current?.id, start, end],
    enabled: valid,
    queryFn: async () =>
      (
        await OrdersService.report({
          query: { start, end, shop_id: current?.id },
        })
      ).data,
  })
  const report = result.data
  const rows = report?.[dimension] ?? []
  const columns = [
    dimensions[dimension],
    "订单",
    "销售额",
    "退款",
    "商品成本",
    "平台费",
    "运费",
    "附加费",
    "回款差额",
    "利润",
    "亏损单数",
    "亏损合计",
    ...Object.values(expenses),
  ]
  const t = report?.totals
  function csv() {
    const lines = [
      columns.join(","),
      ...rows.map((v) => [quote(v.name), ...values(v)].join(",")),
    ]
    download(
      new Blob([`\uFEFF${lines.join("\r\n")}`], {
        type: "text/csv;charset=utf-8",
      }),
      `经营报表-${dimensions[dimension]}-${start}-${end}-CNY.csv`,
    )
  }
  return (
    <div className="space-y-5 text-sm">
      <header>
        <h1 className="text-xl font-semibold">经营报表</h1>
        <p className="text-muted-foreground">
          按北京时间下单日期统计 · 金额均为人民币 · 排除模拟单和取消单
        </p>
      </header>
      <section className="panel flex flex-wrap items-center gap-2 p-4">
        {[7, 30, 90].map((n) => (
          <Button
            key={n}
            size="sm"
            variant={
              start === date(n - 1) && end === date() ? "secondary" : "outline"
            }
            onClick={() => {
              setStart(date(n - 1))
              setEnd(date())
            }}
          >
            近 {n} 天
          </Button>
        ))}
        <Input
          className="w-40"
          type="date"
          aria-label="开始日期"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        至
        <Input
          className="w-40"
          type="date"
          aria-label="结束日期"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </section>
      {!valid ? (
        <p>请选择起止日期，范围最多 366 天。</p>
      ) : result.isError ? (
        <Button onClick={() => result.refetch()}>重新加载报表</Button>
      ) : !report || !t ? (
        <p>正在汇总…</p>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["销售额", t.sales],
              ["退款", t.refunds],
              ["商品成本", t.cost],
              ["利润", t.profit],
            ].map(([k, v]) => (
              <div key={k} className="panel p-4">
                <p className="text-muted-foreground">{k}</p>
                <p
                  className={`mt-2 text-xl font-semibold tabular-nums break-all ${Number(v) < 0 ? "text-red-600" : ""}`}
                >
                  ¥{amount(Number(v ?? 0))}
                </p>
              </div>
            ))}
          </section>
          <Performance
            totals={t}
            daily={report.by_day}
            key={start + end + current?.id}
          />
          <p className="text-muted-foreground">
            发货后计入收支，利润 = 销售额 − 退款 − 商品成本 − 平台费 − 运费 −
            附加费 + 回款差额。已核 {t.settled}{" "}
            单，差额为实收减预计回款。售后回算原期间。
          </p>
          <section className="panel p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(dimensions) as (keyof typeof dimensions)[]).map(
                (k) => (
                  <Button
                    variant={dimension === k ? "secondary" : "ghost"}
                    key={k}
                    size="sm"
                    onClick={() => setDimension(k)}
                  >
                    按{dimensions[k]}
                  </Button>
                ),
              )}
              <Button
                className="ml-auto"
                variant="outline"
                disabled={!rows.length}
                onClick={csv}
              >
                导出 CSV
              </Button>
            </div>
            {!rows.length ? (
              <p className="py-6 text-center text-muted-foreground">
                本期还没有已发货的正式订单
              </p>
            ) : (
              <div className="overflow-auto max-h-96">
                <table className="w-full whitespace-nowrap text-right tabular-nums">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      {columns.map((k) => (
                        <th key={k} className="p-3 first:text-left">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows, t].map((v, i) => (
                      <tr
                        key={dimension + i + v.name}
                        className="border-t last:font-bold"
                      >
                        <td className="p-3 text-left">{v.name}</td>
                        {values(v).map((n, j) => (
                          <td key={columns[j + 1]} className="p-3">
                            {n}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              [
                "订单状态",
                Object.entries({
                  待发货: report.pending,
                  已发货: report.shipped,
                  已签收: report.delivered,
                  售后: report.aftersales,
                }),
              ],
              [`销量前十 · 共 ${report.units} 件（扣除退货）`, report.top_skus],
            ].map(([title, items]) => {
              const data = items as [string, number][]
              const max = Math.max(1, ...data.map((v) => v[1]))
              return (
                <section key={String(title)} className="panel p-5 space-y-3">
                  <h2 className="font-semibold">{String(title)}</h2>
                  {!data.length && <p>暂无销量</p>}
                  {data.map(([name, value]) => (
                    <div key={name}>
                      <div className="flex justify-between gap-2 mb-1 break-all">
                        <span>{name}</span>
                        <strong>{value}</strong>
                      </div>
                      <div className="h-2 rounded bg-muted">
                        <div
                          className="h-full bg-primary rounded"
                          style={{ width: `${(value / max) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </section>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function Performance({
  totals: t,
  daily,
}: {
  totals: Totals
  daily: Totals[]
}) {
  const metrics = { profit: "利润", sales: "销售额", refunds: "退款" }
  const [metric, choose] = useState<keyof typeof metrics>("profit")
  const [day, setDay] = useState("")
  const focus = daily.find((x) => x.name === day) ?? daily[daily.length - 1]
  const max = Math.max(1, ...daily.map((x) => Math.abs(x[metric] ?? 0)))
  const revenue = (t.sales ?? 0) - (t.refunds ?? 0)
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      <section className="panel p-4 lg:col-span-2 min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">经营趋势</h2>
          {Object.entries(metrics).map(([key, title]) => (
            <Button
              size="sm"
              variant={key === metric ? "secondary" : "ghost"}
              key={key}
              onClick={() => choose(key as keyof typeof metrics)}
            >
              {title}走势
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          净销售利润率{" "}
          {revenue > 0
            ? `${(((t.profit ?? 0) * 100) / revenue).toFixed(1)}%`
            : "—"}{" "}
          · 亏损 {t.losses ?? 0} 单，合计 ¥{amount(t.loss_amount ?? 0)}
        </p>
        {focus ? (
          <>
            <div className="overflow-x-auto">
              <div
                className="flex relative h-44 items-stretch gap-1 border-b min-w-full"
                style={{ minWidth: daily.length * 12 }}
              >
                <div className="absolute top-1/2 w-full border-t pointer-events-none" />
                {daily.map((d) => {
                  const value = d[metric] ?? 0
                  const label = `${d.name} ${metrics[metric]} ¥${amount(value)}`
                  return (
                    <button
                      type="button"
                      key={d.name}
                      title={label}
                      aria-label={label}
                      className="flex-1 relative hover:bg-muted/50 focus-visible:ring-inset focus-visible:ring-2"
                      onClick={() => setDay(d.name)}
                      onFocus={() => setDay(d.name)}
                      onMouseEnter={() => setDay(d.name)}
                    >
                      <span
                        className={`absolute left-1/2 -translate-x-1/2 rounded-sm w-full max-w-9 ${value < 0 ? "bg-rose-500" : "bg-teal-600"} ${focus === d ? "" : "opacity-60"}`}
                        style={{
                          [value < 0 ? "top" : "bottom"]: "50%",
                          height: `${(Math.abs(value) / max) * 47}%`,
                          minHeight: 1,
                        }}
                      />
                    </button>
                  )
                })}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              仅显示有发货收入或支出的下单日 · 选择柱形查看当天明细
            </p>
            <p className="tabular-nums">
              {focus.name} · {focus.orders} 单 · 销售 ¥
              {amount(focus.sales ?? 0)} · 退款 ¥{amount(focus.refunds ?? 0)} ·
              利润 ¥{amount(focus.profit ?? 0)}
            </p>
          </>
        ) : (
          <p className="py-12 text-center text-muted-foreground">
            暂无发货数据
          </p>
        )}
      </section>
      <section className="panel p-4 space-y-3">
        <h2 className="font-semibold">附加费明细 · ¥{amount(t.extra ?? 0)}</h2>
        {Object.entries(expenses).map(([key, title]) => {
          const value = t.breakdown?.[key] ?? 0
          return (
            <div key={key}>
              <div className="flex justify-between mb-1">
                <span>{title}</span>
                <span>¥{amount(value)}</span>
              </div>
              <div className="rounded bg-muted h-1.5">
                <div
                  className="bg-teal-600 rounded h-full"
                  style={{
                    width: `${(value * 100) / Math.max(1, t.extra ?? 0)}%`,
                  }}
                />
              </div>
            </div>
          )
        })}
        <p className="text-xs text-muted-foreground">
          各项已包含在附加费中，不重复扣减。
        </p>
      </section>
    </div>
  )
}

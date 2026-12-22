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

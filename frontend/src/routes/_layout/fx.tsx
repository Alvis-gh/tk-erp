import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { RefreshCw } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { FxService } from "@/client"
import { displayRate, Source, useRates } from "@/components/Fx"
import { Button } from "@/components/ui/button"
import useAuth from "@/hooks/useAuth"
import { handleError } from "@/utils"
export const Route = createFileRoute("/_layout/fx")({
  component: CurrencyCenter,
  head: () => ({ meta: [{ title: "汇率中心 · TK-ERP" }] }),
})
const names: Record<string, string> = {
  MYR: "马来西亚林吉特",
  THB: "泰铢",
  VND: "越南盾",
  PHP: "菲律宾比索",
  SGD: "新加坡元",
  IDR: "印尼盾",
  USD: "美元",
  GBP: "英镑",
  EUR: "欧元",
}
function CurrencyCenter() {
  const { user } = useAuth()
  const [code, set] = useState("MYR")
  const query = useRates()
  const cache = useQueryClient()
  const refresh = useMutation({
    mutationFn: async () => (await FxService.refresh()).data,
    onSuccess: (data) => {
      cache.setQueryData(["fx", "latest"], data)
      cache.invalidateQueries({ queryKey: ["fx"] })
      if (data.sync.failed) toast.error("更新失败，已保留缓存")
      else toast.success("已核对最新参考汇率")
    },
    onError: handleError.bind(toast.error),
  })
  const data = query.data
  const history = data?.history ?? []
  const latest = history[0]
  const series = history.slice(0, 30).reverse()
  const values = series.map((h) => h.rates[code])
  const min = Math.min(...values),
    max = Math.max(...values)
  const points = values.map((v, i) => [
    (i * 600) / Math.max(1, values.length - 1),
    max === min ? 70 : 130 - (120 * (v - min)) / (max - min),
  ])
  return (
    <main className="space-y-5 text-sm">
      <div className="flex gap-3 flex-wrap items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">汇率中心</h1>
          <p className="text-muted-foreground mt-1">
            每 1 单位外币可兑换的人民币金额 · 每日参考价
          </p>
        </div>
        {user?.is_superuser && (
          <Button
            disabled={refresh.isPending || !data?.enabled}
            onClick={() => refresh.mutate()}
          >
            <RefreshCw className={refresh.isPending ? "animate-spin" : ""} />
            {refresh.isPending ? "更新中…" : "立即刷新"}
          </Button>
        )}
      </div>
      <div className="panel p-4 space-y-1">
        <Source data={data} loading={query.isPending} error={query.isError} />
        <p className="text-xs text-muted-foreground">
          {data?.enabled === false
            ? "自动更新已关闭"
            : "自动检查更新，手动与自动合计每小时最多请求一次。"}{" "}
          {data?.sync.success
            ? `最近同步 ${new Date(data.sync.success * 1000).toLocaleString("zh-CN")}`
            : ""}{" "}
        </p>
        {query.isError && (
          <Button onClick={() => query.refetch()}>重新读取</Button>
        )}
      </div>
      {latest && (
        <>
          <section className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {Object.entries(names).map(([k, name]) => (
              <button
                type="button"
                key={k}
                className={`panel text-left p-4 space-y-1 ${k === code ? "ring-2 ring-primary" : "hover:bg-muted"}`}
                aria-pressed={k === code}
                onClick={() => set(k)}
              >
                <strong>{k}</strong>
                <p className="text-xs text-muted-foreground">{name}</p>
                <p className="text-lg font-semibold tabular-nums">
                  ¥{displayRate(latest.rates[k])}
                </p>
              </button>
            ))}
          </section>
          <section className="panel p-5 space-y-3">
            <h2 className="font-semibold">
              {code} / CNY · 最近 {series.length} 个发布日
            </h2>
            {series.length < 2 ? (
              <p className="text-muted-foreground">
                已保存首日汇率，下一发布日更新后显示走势。
              </p>
            ) : (
              <>
                <p>
                  最低 {displayRate(min)} · 最高 {displayRate(max)}
                </p>
                <svg
                  viewBox="-5 0 610 140"
                  className="w-full max-h-60 text-teal-600"
                  role="img"
                >
                  <title>{code} 汇率走势</title>
                  <polyline
                    points={points.map((p) => p.join(",")).join(" ")}
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="2"
                  />
                  {series.map((h, i) => (
                    <circle
                      key={h.day}
                      cx={points[i][0]}
                      cy={points[i][1]}
                      r="4"
                      fill="currentColor"
                    >
                      <title>
                        {h.day} · {displayRate(h.rates[code])}
                      </title>
                    </circle>
                  ))}
                </svg>
              </>
            )}
            <details>
              <summary className="cursor-pointer">
                历史明细（最近 90 个发布日）
              </summary>
              {history.map((h) => (
                <div key={h.day} className="flex justify-between border-b py-2">
                  <time>{h.day}</time>
                  {displayRate(h.rates[code])}
                </div>
              ))}
            </details>
          </section>
        </>
      )}
    </main>
  )
}

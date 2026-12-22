import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { FxService, type Rates } from "@/client"
import { Input } from "@/components/ui/input"
export const displayRate = (rate?: number) =>
  rate ? String(Number((rate / 1e8).toFixed(8))) : ""
export function useRates(day?: string) {
  return useQuery({
    queryKey: ["fx", day ?? "latest"],
    queryFn: async () => (await FxService.rates({ query: { day } })).data,
    staleTime: 60000,
    refetchInterval: 300000,
    retry: 1,
  })
}
export function Source({
  data,
  loading,
  day,
  error,
}: {
  data?: Rates
  loading: boolean
  day?: string
  error: boolean
}) {
  const latest = data?.history[0]
  const warning =
    error ||
    !latest ||
    (!day && (data?.stale || data?.sync.failed || !data?.enabled))
  const label = loading
    ? "正在读取参考汇率…"
    : !latest
      ? day
        ? "当天无本地快照，请手填历史汇率"
        : "暂无可用汇率，请手动填写"
      : day
        ? `历史快照 ${day}`
        : (warning ? "缓存汇率，更新暂停或延迟，请核对 · " : "参考汇率 · ") +
          latest.day
  return (
    <p
      className={`text-xs leading-5 ${warning && !loading ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}
    >
      {label} ·{" "}
      <a
        className="underline"
        href="https://www.exchangerate-api.com"
        target="_blank"
        rel="noreferrer"
      >
        Rates By Exchange Rate API
      </a>
    </p>
  )
}
export function OrderRate({
  currency,
  day,
}: {
  currency: string
  day?: string
}) {
  const query = useRates(day)
  const [manual, set] = useState<string>()
  const auto = displayRate(query.data?.history[0]?.rates[currency])
  return (
    <>
      <div>
        <label htmlFor="rate">汇率（兑人民币）</label>
        <Input
          id="rate"
          name="rate"
          type="number"
          required
          min=".00000001"
          step=".00000001"
          max="1000"
          value={manual ?? auto}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      <div className="col-span-full flex flex-wrap gap-2 items-center justify-between">
        <Source
          data={query.data}
          loading={query.isPending}
          error={query.isError}
          day={day}
        />
        {manual !== undefined && (
          <button
            type="button"
            className="text-xs underline"
            onClick={() => set(undefined)}
          >
            手动汇率 · 恢复自动
          </button>
        )}
      </div>
    </>
  )
}

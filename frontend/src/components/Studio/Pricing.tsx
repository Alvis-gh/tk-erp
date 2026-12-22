import { useState } from "react"
import { displayRate, Source, useRates } from "@/components/Fx"
import { Input } from "@/components/ui/input"
export type Fields = Record<string, string>
export const markets = {
  MYR: "马来西亚",
  THB: "泰国",
  VND: "越南",
  PHP: "菲律宾",
  SGD: "新加坡",
  IDR: "印度尼西亚",
}
export function quote(d: Fields) {
  const n = (key: string) => Number(d[key] || 0)
  const cost = n("cost") + n("shipping") + n("pack")
  const deductions = (n("platform") + n("commission") + n("adRate")) / 100
  const margin = n("margin") / 100
  const discount = n("discount") / 100
  const valid =
    [
      "cost",
      "shipping",
      "pack",
      "platform",
      "commission",
      "adRate",
      "margin",
      "discount",
    ].every((key) => Number.isFinite(n(key)) && n(key) >= 0) &&
    cost > 0 &&
    deductions + margin < 1 &&
    discount < 1
  const floor = cost / (1 - deductions)
  const transaction = cost / (1 - deductions - margin)
  const price = transaction / (1 - discount)
  return {
    valid,
    price,
    floor,
    profit: transaction * margin,
    cost,
    deductions,
    discount,
  }
}
export function Pricing({
  data,
  compare = false,
  patch,
}: {
  compare?: boolean
  data: Fields
  patch: (key: string, value: string) => void
}) {
  const fx = useRates()
  const [prices, setPrices] = useState<Fields>({})
  const { valid, price, floor, profit, cost, deductions, discount } =
    quote(data)
  return (
    <section className="space-y-3 text-sm">
      <div className="rounded-xl bg-teal-950 text-white grid grid-cols-3 gap-3 p-4">
        {valid ? (
          [
            ["建议标价", price],
            ["保本成交价", floor],
            ["折后利润", profit],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="text-teal-100 text-xs">{k}</p>
              <strong className="text-lg break-all">
                ¥{Number(v).toFixed(2)}
              </strong>
            </div>
          ))
        ) : (
          <p className="col-span-full">
            请填写成本，合计费率与目标利润率须低于 100%。
          </p>
        )}
      </div>
      <p className="text-muted-foreground">
        模板按每 1
        单位外币兑换的人民币数换算。留空自动跟随最新汇率，手动输入后固定。缓冲仅影响外币定价。
      </p>
      <Source data={fx.data} loading={fx.isPending} error={fx.isError} />
      <label htmlFor="buffer" className="flex gap-3 items-center">
        汇率缓冲（0–5%）
        <Input
          id="buffer"
          className="w-24"
          type="number"
          min="0"
          max="5"
          step=".01"
          placeholder="0"
          value={data.buffer ?? ""}
          onChange={(e) => patch("buffer", e.target.value)}
        />
      </label>
      {Object.entries(markets).map(([code, label]) => {
        const auto = displayRate(fx.data?.history[0]?.rates[code])
        const rate =
          Number(data[code] || auto) * (1 - Number(data.buffer || 0) / 100)
        const unit = ["VND", "IDR"].includes(code) ? 1 : 100
        const available =
          valid &&
          rate > 0 &&
          Number(data.buffer || 0) >= 0 &&
          Number(data.buffer || 0) <= 5 &&
          Number(data[code] || auto) <= 1000
        const sale = Number(prices[code] || 0) * (1 - discount) * rate
        const net = sale * (1 - deductions) - cost
        const local = (n: number) =>
          available
            ? (Math.ceil((n / rate) * unit) / unit).toLocaleString("zh-CN", {
                maximumFractionDigits: 2,
              })
            : "—"
        return (
          <div
            key={code}
            className="grid grid-cols-[1fr_1fr_1.2fr] items-center gap-2 border-b pb-2"
          >
            <label htmlFor={code}>
              {label} · {code}
            </label>
            <div>
              <Input
                id={code}
                type="number"
                step=".00000001"
                min=".00000001"
                max="1000"
                value={data[code] ?? ""}
                placeholder={auto || "汇率"}
                onChange={(e) => patch(code, e.target.value)}
              />
              {data[code] ? (
                <button
                  type="button"
                  className="text-xs text-primary underline"
                  onClick={() => patch(code, "")}
                >
                  恢复自动
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {auto ? "自动" : "待填写"}
                </span>
              )}
            </div>
            <div className="text-right break-all">
              <strong>{local(price)}</strong>
              <p className="text-xs text-muted-foreground">
                保本 {local(floor)}
              </p>
            </div>
            {compare && (
              <div className="col-span-full grid grid-cols-[1fr_1fr_1.2fr] items-center gap-2 text-xs">
                <label htmlFor={`price-${code}`}>拟售标价 · {code}</label>
                <Input
                  id={`price-${code}`}
                  type="number"
                  min={1 / unit}
                  step={1 / unit}
                  placeholder="输入标价"
                  value={prices[code] ?? ""}
                  onChange={(e) =>
                    setPrices({ ...prices, [code]: e.target.value })
                  }
                />
                <div className="text-right break-all">
                  {available && sale > 0 && Number.isFinite(sale) ? (
                    <span
                      className={
                        net < 0
                          ? "text-destructive"
                          : "text-teal-700 dark:text-teal-300"
                      }
                    >
                      折后利润 ¥{net.toFixed(2)}
                      <br />
                      利润率 {((100 * net) / sale).toFixed(1)}%
                    </span>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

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
  const valid = cost > 0 && deductions + margin < 1 && discount < 1
  const floor = cost / (1 - deductions)
  const transaction = cost / (1 - deductions - margin)
  const price = transaction / (1 - discount)
  return { valid, price, floor, profit: transaction * margin }
}
export function Pricing({
  data,
  patch,
}: {
  data: Fields
  patch: (key: string, value: string) => void
}) {
  const { valid, price, floor, profit } = quote(data)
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
        单位外币兑换的人民币数换算。输入目标市场汇率即可比较标价，向上取整至当地最小计价单位。
      </p>
      {Object.entries(markets).map(([code, label]) => {
        const rate = Number(data[code])
        const unit = ["VND", "IDR"].includes(code) ? 1 : 100
        const local = (n: number) =>
          valid && rate > 0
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
            <Input
              id={code}
              type="number"
              step=".00000001"
              min=".00000001"
              max="1000"
              value={data[code] ?? ""}
              placeholder="汇率"
              onChange={(e) => patch(code, e.target.value)}
            />
            <div className="text-right break-all">
              <strong>{local(price)}</strong>
              <p className="text-xs text-muted-foreground">
                保本 {local(floor)}
              </p>
            </div>
          </div>
        )
      })}
    </section>
  )
}

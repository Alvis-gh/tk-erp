import { type Fields, quote } from "./Pricing"

export function tiers(input: string) {
  const result = input
    .trim()
    .split(/[,，\n]/)
    .map((entry) => {
      const parts = entry.trim().split(/[:：]/)
      if (
        parts.length !== 2 ||
        !parts.every((p) => /^\d+(\.\d{1,2})?$/.test(p.trim()))
      )
        return [0, 0]
      return parts.map(Number)
    })
  return result.every(
    ([g, fee], i) =>
      Number.isSafeInteger(g) &&
      g > 0 &&
      g <= 1e8 &&
      fee <= 1e7 &&
      (!i || g > result[i - 1][0]),
  )
    ? result
    : null
}
export function plan(d: Fields, cost: number, grams: number) {
  const dims = [d.long, d.wide, d.high].map(Number)
  const volumetric = dims.every((n) => n === 0)
    ? 0
    : dims.every((n) => n > 0) && +d.divisor > 0
      ? (dims[0] * dims[1] * dims[2] * 1000) / +d.divisor
      : NaN
  const weight = Math.ceil(Math.max(grams, volumetric))
  if (!Number.isFinite(weight) || grams <= 0) return { error: "检查重量和尺寸" }
  const tier = tiers(d.bands)?.find(([limit]) => weight <= limit)
  if (!tier) return { error: "缺少对应运费档" }
  const rate = Number(d.rate)
  if (!(rate > 0 && rate <= 1000)) return { error: "检查汇率" }
  const q = quote({ ...d, cost: String(cost), shipping: String(tier[1]) })
  if (!q.valid || cost <= 0 || !(+d.minimum >= 0 && +d.minimum < 100))
    return { error: "检查成本、费用或利润率" }
  const unit = ["IDR", "VND"].includes(d.market) ? 1 : 100
  const base = q.price / rate
  const price =
    d.ending === "9"
      ? Math.ceil((base - 9) / 10) * 10 + 9
      : d.ending === ".99" && unit === 100
        ? Math.ceil(base - 0.99) + 0.99
        : Math.ceil(base * unit) / unit
  if (!Number.isSafeInteger(Math.round(price * unit)) || price <= 0)
    return { error: "检查价格范围" }
  const sale = price * rate * (1 - q.discount)
  const net = sale * (1 - q.deductions) - q.cost
  if ((net / sale) * 100 + 1e-8 < +d.minimum) return { error: "低于最低利润率" }
  return { weight, shipping: tier[1], price, net, margin: (net / sale) * 100 }
}

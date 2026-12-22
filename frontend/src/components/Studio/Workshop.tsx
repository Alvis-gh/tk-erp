import { useId, useState } from "react"
import type { ProductPublic } from "@/client"
import { displayRate, Source, useRates } from "@/components/Fx"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { type Fields, markets } from "./Pricing"
import { plan, tiers } from "./planner"
import { Assets, useResources } from "./Resources"

type Props = { products: ProductPublic[] }
const tabs = ["选品比价", "组合商品", "运费与批量定价", "站点草稿"]
export function Workshop({ products }: Props) {
  const [tab, set] = useState(2)
  const [open, show] = useState(false)
  return (
    <div className="panel text-sm">
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary className="cursor-pointer p-3 font-medium">
          商品工作台 · 素材、比价、组合与站点定价
        </summary>
        {open && (
          <div className="p-3 space-y-3 border-t">
            <Assets />
            <div className="flex flex-wrap gap-2">
              {tabs.map((name, i) => (
                <Button
                  key={name}
                  size="sm"
                  variant={tab === i ? "default" : "outline"}
                  onClick={() => set(i)}
                >
                  {name}
                </Button>
              ))}
            </div>
            {tab === 0 && <Comparison />}
            {tab === 1 && <Bundle products={products} />}
            <div hidden={tab !== 2}>
              <Planner products={products} />
            </div>
            {tab === 3 && <Drafts />}
          </div>
        )}
      </details>
    </div>
  )
}

function Comparison() {
  const [search, set] = useState("")
  const list = useResources("source", search)
  const rows = list.rows
    .filter((r) => r.details.cost?.trim() && +r.details.cost >= 0)
    .sort((a, b) => +a.details.cost - +b.details.cost)
  return (
    <div className="space-y-2">
      <p>
        来自运营中心的选品采集箱。搜索同款名称，按本页采购价从低到高排列，价差未扣运费与佣金。
      </p>
      <Input
        placeholder="同款名称"
        value={search}
        maxLength={100}
        onChange={(e) => {
          list.setPage(0)
          set(e.target.value)
        }}
      />
      {rows.map(({ id, title, details: d }) => (
        <div className="border-b py-2 grid sm:grid-cols-4" key={id}>
          <strong>
            {title} · {d.spec}
          </strong>
          <span>{d.supplier || "供应商待填"}</span>
          <span>采购 ¥{d.cost}</span>
          <span>
            {+d.competitor > 0
              ? `竞品 ¥${d.competitor} · 价差 ¥${(+d.competitor - +d.cost).toFixed(2)}`
              : "无竞品价"}
          </span>
        </div>
      ))}
      {!rows.length && <p>暂无有效采购报价</p>}
      {list.controls}
    </div>
  )
}

function Bundle({ products }: Props) {
  const list = useResources("bundle")
  const [name, setName] = useState("")
  const [qty, set] = useState<Fields>({})
  const variants = products.flatMap((p) => p.variants)
  const rows = variants
    .map((v) => ({ ...v, n: Number(qty[v.id] || 0) }))
    .filter((v) => v.n !== 0)
  const valid =
    rows.length >= 2 &&
    rows.length <= 50 &&
    rows.every((v) => Number.isInteger(v.n) && v.n > 0 && v.n <= 999)
  const cost = rows.reduce((sum, v) => sum + v.cost_cents * v.n, 0) / 100
  const weight = rows.reduce((sum, v) => sum + v.weight_g * v.n, 0)
  const stock = Math.max(
    0,
    Math.min(...rows.map((v) => Math.floor((v.stock ?? 0) / v.n))),
  )
  return (
    <div className="space-y-2">
      <p>
        勾选下方商品，填写每套用量。只保存组合方案快照，按账面库存估算，未扣预占，不参与出入库。
      </p>
      <Input
        aria-label="组合名称"
        placeholder="组合名称"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="grid gap-2 sm:grid-cols-3 max-h-64 overflow-auto">
        {variants.map((v) => (
          <label htmlFor={`plan-${v.id}`} key={v.id}>
            {v.code} · {v.spec}
            <Input
              id={`plan-${v.id}`}
              type="number"
              min={0}
              max={999}
              value={qty[v.id] ?? ""}
              onChange={(e) => set({ ...qty, [v.id]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <p>
        {valid
          ? `成本 ¥${cost.toFixed(2)} · ${weight} g · 预计可组 ${stock} 套`
          : "请选择 2 至 50 个 SKU，用量为 1 至 999 的整数"}
      </p>
      <Button
        disabled={!valid || list.disabled || !name.trim()}
        onClick={() =>
          list.save(name, {
            cost: String(cost),
            weight: String(weight),
            parts: rows.map((v) => `${v.code} × ${v.n}`).join("、"),
          })
        }
      >
        保存组合
      </Button>
      {list.rows.map((r) => (
        <p key={r.id}>
          {r.title} · {r.details.parts} · ¥{r.details.cost} · {r.details.weight}{" "}
          g{" "}
          <button
            type="button"
            disabled={list.disabled}
            onClick={() => list.remove(r.id)}
          >
            删除
          </button>
        </p>
      ))}
      {list.controls}
    </div>
  )
}

const labels = {
  long: "长 cm",
  wide: "宽 cm",
  high: "高 cm",
  divisor: "体积系数 cm³/kg",
  pack: "包装 ¥",
  platform: "平台费 %",
  commission: "佣金 %",
  adRate: "广告 %",
  discount: "折扣减 %",
  margin: "目标利润率 %",
  minimum: "最低利润率 %",
}
const initial: Fields = {
  market: "MYR",
  bands: "",
  long: "",
  wide: "",
  high: "",
  divisor: "6000",
  pack: "",
  platform: "",
  commission: "",
  adRate: "",
  discount: "",
  margin: "20",
  minimum: "10",
  ending: "",
  rate: "",
}
function Planner({ products }: Props) {
  const templates = useResources("freight")
  const drafts = useResources("market_draft")
  const fx = useRates()
  const [data, set] = useState(initial)
  const patch = (k: string, v: string) => set({ ...data, [k]: v })
  const [name, title] = useState("")
  const rate = data.rate || displayRate(fx.data?.history[0]?.rates[data.market])
  const inputs = { ...data, rate }
  const rows = products.flatMap((p) =>
    p.variants.map((v) => ({
      p,
      v,
      r: plan(inputs, v.cost_cents / 100, v.weight_g),
    })),
  )
  return (
    <div className="space-y-3">
      <p>
        先勾选下方商品。按单件实重和体积重取大值，向上取整到克。尺寸可全部留空，各
        SKU 共用包装尺寸。费用为人民币。
      </p>
      <div className="flex gap-2 flex-wrap">
        {Object.entries(markets).map(([code, label]) => (
          <Button
            key={code}
            size="sm"
            variant={code === data.market ? "default" : "outline"}
            onClick={() => {
              if (data.market !== code)
                set({ ...data, market: code, bands: "", rate: "" })
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <label htmlFor="plan-bands" className="sm:col-span-2">
          运费档（克上限:元，按重量递增）
          <Input
            id="plan-bands"
            maxLength={1000}
            value={data.bands}
            placeholder="500:8,1000:12,2000:20"
            onChange={(e) => patch("bands", e.target.value)}
          />
        </label>
        <label htmlFor="plan-rate">
          1 {data.market} 折人民币
          <Input
            id="plan-rate"
            type="number"
            step="any"
            value={rate}
            onChange={(e) => patch("rate", e.target.value)}
          />
        </label>
        {Object.entries(labels).map(([key, label]) => (
          <label htmlFor={`plan-${key}`} key={key}>
            {label}
            <Input
              id={`plan-${key}`}
              type="number"
              min={0}
              step="any"
              value={data[key]}
              onChange={(e) => patch(key, e.target.value)}
            />
          </label>
        ))}
        <label>
          标价向上取整
          <select
            className="border bg-background rounded-md w-full h-9"
            value={data.ending}
            onChange={(e) => patch("ending", e.target.value)}
          >
            <option value="">最小货币单位</option>
            <option value="9">个位为 9</option>
            <option value=".99">.99（越南和印尼按整数）</option>
          </select>
        </label>
      </div>
      {data.rate ? (
        <p>手填汇率，清空可恢复参考值</p>
      ) : (
        <Source data={fx.data} loading={fx.isLoading} error={fx.isError} />
      )}
      <div className="flex gap-2">
        <Input
          className="max-w-60"
          maxLength={100}
          placeholder="运费模板名称"
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <Button
          variant="outline"
          disabled={!name.trim() || !tiers(data.bands) || templates.disabled}
          onClick={() => templates.save(name, { ...data, rate: "" })}
        >
          保存模板（不含汇率）
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {templates.rows.map((t) => (
          <span className="bg-muted p-2 rounded-md" key={t.id}>
            <button
              type="button"
              onClick={() => set({ ...initial, ...t.details, rate: "" })}
            >
              {t.details.market} · {t.title}
            </button>{" "}
            <button
              type="button"
              aria-label="删除运费模板"
              disabled={templates.disabled}
              onClick={() => templates.remove(t.id)}
            >
              ×
            </button>
          </span>
        ))}
        {templates.controls}
      </div>
      <div className="max-h-72 overflow-auto">
        {rows.map(({ p, v, r }) => (
          <div key={v.id} className="grid sm:grid-cols-3 gap-1 p-2 border-b">
            <strong>{v.code}</strong>
            {"error" in r ? (
              <span className="text-amber-700">{r.error}</span>
            ) : (
              <>
                <span>
                  {r.weight} g · 运费 ¥{r.shipping} · {data.market} {r.price}
                </span>
                <span>
                  利润 ¥{r.net.toFixed(2)} · {r.margin.toFixed(1)}%
                  {!p.cover_id || !p.category || !p.description
                    ? " · 资料待补"
                    : ""}
                </span>
              </>
            )}
          </div>
        ))}
      </div>
      <Button
        disabled={
          drafts.disabled ||
          !rows.length ||
          rows.length > 20 ||
          rows.some((row) => "error" in row.r)
        }
        onClick={() =>
          drafts.batch(
            rows.flatMap(({ p, v, r }) =>
              "error" in r
                ? []
                : [
                    {
                      kind: "market_draft" as const,
                      title: p.name,
                      details: {
                        market: data.market,
                        rate,
                        sku: v.code,
                        variant: v.id,
                        price: String(r.price),
                        shipping: String(r.shipping),
                        category: p.category || "",
                        description: p.description || "",
                        cover: p.cover_id || "",
                        spec: v.spec,
                        margin: r.margin.toFixed(2),
                      },
                    },
                  ],
            ),
          )
        }
      >
        生成站点草稿（{rows.length} / 20）
      </Button>
      <p className="text-muted-foreground text-xs">
        每个 SKU 一份新草稿。切换国家后重新定价即可另存版本，仅供本地预检。
      </p>
    </div>
  )
}

function Drafts() {
  const drafts = useResources("market_draft")
  return (
    <div className="space-y-3">
      <p>
        按保存时的商品资料预检。封面仅检查是否有引用，发布前需重新核实图片、类目、价格和当地规则。
      </p>
      {drafts.rows.map((row) => (
        <Draft
          key={row.id + String(row.updated_at)}
          name={row.title}
          data={row.details}
          disabled={drafts.disabled}
          save={(name, d) => drafts.save(name, d, row.id)}
          remove={() => drafts.remove(row.id)}
        />
      ))}
      {!drafts.rows.length && <p>尚无站点草稿</p>}
      {drafts.controls}
    </div>
  )
}
function Draft({
  name,
  data,
  disabled,
  save,
  remove,
}: {
  name: string
  data: Fields
  disabled: boolean
  save: (n: string, d: Fields) => void
  remove: () => void
}) {
  const uid = useId()
  const [title, set] = useState(name),
    [description, write] = useState(data.description)
  const missing = [
    !title.trim() && "标题",
    !description?.trim() && "描述",
    !data.category && "分类",
    !data.cover && "主图",
    !(+data.price > 0) && "价格",
    !data.sku && "SKU",
  ].filter(Boolean)
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer">
        {data.market} {data.price} · {data.sku} · {title} ·{" "}
        {missing.length ? `待补 ${missing.join("、")}` : "基础预检通过"}
      </summary>
      <label htmlFor={`${uid}-title`}>
        站点标题
        <Input
          id={`${uid}-title`}
          value={title}
          maxLength={150}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <label>
        站点描述
        <textarea
          className="border w-full my-2 rounded p-2"
          maxLength={12000}
          value={description}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <Button
        disabled={disabled || !title.trim()}
        onClick={() => save(title, { ...data, description })}
      >
        保存本站版本
      </Button>{" "}
      <Button variant="outline" disabled={disabled} onClick={remove}>
        删除
      </Button>
    </details>
  )
}

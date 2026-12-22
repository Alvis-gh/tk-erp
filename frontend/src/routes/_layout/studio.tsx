import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { toast } from "sonner"
import { type EntryInput, type Prompt, StudioService } from "@/client"
import { type Fields, Pricing, quote } from "@/components/Studio/Pricing"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useDirectoryContext } from "@/components/Workspace"
import { useLocked } from "@/hooks/useLocked"
import { useSearchTerm } from "@/hooks/useSearchTerm"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/studio")({
  component: Studio,
  head: () => ({ meta: [{ title: "运营中心 · TK-ERP" }] }),
})
type Kind = keyof typeof tabs
const tabs = {
  source: "选品采集箱",
  pricing: "定价模板",
  listing: "文案草稿",
  creator: "达人档案",
  sample: "寄样跟进",
  campaign: "广告投放",
}
const labels = {
  source: "商品名称",
  pricing: "模板名称",
  listing: "草稿名称",
  creator: "达人昵称",
  sample: "寄样单号",
  campaign: "广告计划名称",
}
const fields: Record<Kind, Fields> = {
  source: {
    url: "货源链接",
    supplier: "供应商",
    sku: "SKU",
    cost: "采购价（元）",
    weight: "重量（克）",
    spec: "规格",
    competitor: "竞品售价（元）",
    status: "选品进度",
    notes: "商品资料",
  },
  pricing: {
    cost: "采购成本（元）",
    shipping: "总物流（元）",
    pack: "包材等（元）",
    platform: "平台费（%）",
    commission: "达人佣金（%）",
    adRate: "广告占比（%）",
    margin: "目标利润率（%）",
    discount: "活动折扣（减 %）",
  },
  listing: {
    sku: "SKU",
    language: "目标语言",
    notes: "商品资料 / 待翻译原文",
    headline: "商品标题",
    description: "商品描述",
    translation: "翻译结果",
  },
  creator: {
    account: "平台账号",
    market: "市场",
    contact: "联系方式",
    commission: "佣金（%）",
    status: "合作进度",
    sales: "带货额（元）",
    notes: "沟通记录",
  },
  sample: {
    creator: "关联达人",
    sku: "样品 SKU",
    qty: "寄样数量",
    spend: "寄样总成本（元）",
    date: "寄样日期",
    tracking: "物流单号",
    status: "跟进状态",
    notes: "反馈与内容链接",
  },
  campaign: {
    sku: "推广 SKU",
    market: "市场",
    date: "投放日期",
    spend: "广告支出（元）",
    sales: "归因销售额（元）",
    orders: "转化单数",
    notes: "投放记录",
  },
}
const choices: Record<string, string[]> = {
  language: [
    "英语",
    "泰语",
    "马来语",
    "越南语",
    "菲律宾语",
    "印尼语",
    "简体中文",
  ],
  source: ["待评估", "准备上架", "已淘汰"],
  sample: ["待寄出", "运输中", "已签收", "已发布"],
  creator: ["待联系", "已联系", "合作中", "暂停合作"],
}
const numeric =
  "cost weight competitor shipping pack platform commission adRate margin discount sales qty spend orders".split(
    " ",
  )
const percent = ["platform", "commission", "adRate", "margin", "discount"]
const defaults = (kind: Kind): Fields =>
  kind === "pricing"
    ? { margin: "20" }
    : kind === "listing"
      ? { language: "英语" }
      : choices[kind]
        ? { status: choices[kind][0] }
        : {}
const metric = (k: Kind, d: Fields) => {
  if (k === "pricing")
    return quote(d).valid ? `建议标价 ¥${quote(d).price.toFixed(2)}` : ""
  if (k === "campaign")
    return `ROAS ${Number(d.spend) > 0 ? (Number(d.sales || 0) / Number(d.spend)).toFixed(2) : "—"} · 每单成本 ${Number(d.orders) > 0 ? `¥${(Number(d.spend || 0) / Number(d.orders)).toFixed(2)}` : "—"}`
  if (k === "creator")
    return `预计佣金 ¥${((Number(d.sales || 0) * Number(d.commission || 0)) / 100).toFixed(2)}`
  return [d.sku, d.status, d.language, d.creator].filter(Boolean).join(" · ")
}
function Studio() {
  const restricted = useLocked("studio")
  const { user } = useDirectoryContext()
  const [kind, tab] = useState<Kind>("source")
  const [input, search, q, typing] = useSearchTerm()
  const [skip, page] = useState(0)
  const [id, edit] = useState<string>()
  const [title, name] = useState("")
  const [data, set] = useState<Fields>(() => defaults("source"))
  const patch = (key: string, value: string) =>
    set((prev) => ({ ...prev, [key]: value }))
  const cache = useQueryClient()
  function reset(k: Kind, initial: Fields = {}, label = "", key?: string) {
    if (k !== kind) {
      search("")
      page(0)
    }
    tab(k)
    edit(key)
    name(label)
    set({ ...defaults(k), ...initial })
  }
  const list = useQuery({
    queryKey: ["desk", user?.id, kind, skip, q],
    enabled: !typing,
    gcTime: 30000,
    queryFn: async ({ signal }) =>
      (await StudioService.entries({ signal, query: { kind, skip, q } })).data,
  })
  const save = useMutation({
    mutationFn: async (entry: EntryInput | string) => {
      if (typeof entry === "string")
        return (await StudioService.removeEntry({ path: { id: entry } })).data
      return (await StudioService.writeEntry({ body: entry })).data
    },
    onError: handleError.bind(toast.error),
    onSuccess: (_, action) => {
      if (typeof action !== "string" || action === id) reset(kind)
      cache.invalidateQueries({ queryKey: ["desk"] })
      page(0)
      search("")
      toast.success(typeof action === "string" ? "已删除" : "已保存")
    },
  })
  const ai = useMutation({
    mutationFn: async (body: Prompt) =>
      (await StudioService.compose({ body })).data.message,
    onError: handleError.bind(toast.error),
    onSuccess: (text, body) =>
      patch(
        {
          生成标题: "headline",
          润色标题: "headline",
          提炼三条卖点: "description",
          生成描述: "description",
          翻译原文: "translation",
        }[body.mode],
        text,
      ),
  })
  const convert = useMutation({
    mutationFn: async () =>
      StudioService.importProducts({
        body: {
          products: [
            {
              name: title,
              variants: [
                {
                  code: data.sku,
                  spec: data.spec || "默认",
                  weight_g: Number(data.weight || 0),
                  cost_cents: Math.round(Number(data.cost) * 100),
                },
              ],
            },
          ],
        },
      }),
    onSuccess: () => {
      for (const key of ["products", "inventory", "purchase-skus"])
        cache.invalidateQueries({ queryKey: [key] })
      toast.success("已新增至商品库")
    },
    onError: handleError.bind(toast.error),
  })
  const locked = save.isPending || ai.isPending || convert.isPending
  const ro = restricted
  const productLocked = useLocked("products")
  return (
    <div className="space-y-4 text-sm">
      <header>
        <h1 className="text-xl font-bold">运营中心</h1>
        <p className="text-muted-foreground mt-1">
          个人工作区 · 跨店使用，按账号保存。切换前请先保存编辑。
        </p>
      </header>
      <div className="panel flex flex-wrap gap-1 p-2">
        {(Object.keys(tabs) as Kind[]).map((k) => (
          <Button
            key={k}
            disabled={locked}
            variant={k === kind ? "default" : "ghost"}
            onClick={() => reset(k)}
          >
            {tabs[k]}
          </Button>
        ))}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(260px,1fr)_2fr]">
        <section className="panel p-4 space-y-3">
          <div className="flex gap-2">
            <Input
              placeholder="搜索名称"
              aria-label="搜索记录"
              value={input}
              onChange={(e) => {
                page(0)
                search(e.target.value)
              }}
            />
            {!ro && (
              <Button
                disabled={locked}
                variant="outline"
                onClick={() => reset(kind)}
              >
                新建
              </Button>
            )}
          </div>
          {list.isError ? (
            <Button onClick={() => list.refetch()}>重新加载</Button>
          ) : typing || !list.data ? (
            <p>加载中…</p>
          ) : list.data.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">暂无记录</p>
          ) : (
            list.data.slice(0, 50).map((r) => (
              <button
                type="button"
                disabled={locked}
                className={`w-full border-b p-3 rounded-md text-left break-all hover:bg-muted ${id === r.id ? "bg-muted" : ""}`}
                key={r.id}
                onClick={() => reset(kind, r.details, r.title, r.id)}
              >
                <strong>{r.title}</strong>
                <p className="text-muted-foreground text-xs mt-1">
                  {metric(kind, r.details)}
                </p>
              </button>
            ))
          )}
          {(skip > 0 || list.data?.length === 51) && (
            <div className="flex gap-2">
              <Button disabled={!skip} onClick={() => page(skip - 50)}>
                上一页
              </Button>
              <Button
                disabled={list.data?.length !== 51}
                onClick={() => page(skip + 50)}
              >
                下一页
              </Button>
            </div>
          )}
        </section>
        <form
          className="panel p-5 min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (kind === "pricing" && !quote(data).valid)
              return toast.error("请核对成本和费率")
            save.mutate({ kind, id, title, details: data })
          }}
        >
          <h2 className="text-base font-semibold">
            {id ? `查看${tabs[kind]}` : tabs[kind]}
          </h2>
          {kind === "sample" && (
            <p>寄样登记不扣库存，请在库存管理单独办理出库。</p>
          )}
          {kind === "campaign" && (
            <p>广告台账单独分析，订单利润请在销售订单中分摊费用。</p>
          )}
          {kind === "source" && (
            <p>手动采集自有或获授权资料，保存链接不会自动抓取网页。</p>
          )}
          <fieldset
            disabled={ro || locked}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0"
          >
            <div className="col-span-full">
              <label htmlFor="record">{labels[kind]}</label>
              <Input
                id="record"
                required
                maxLength={150}
                value={title}
                onChange={(e) => name(e.target.value)}
              />
            </div>
            {Object.entries(fields[kind]).map(([k, label]) => {
              const options =
                k === "status"
                  ? choices[kind]
                  : k === "language"
                    ? choices.language
                    : undefined
              const long = [
                "notes",
                "description",
                "translation",
                "headline",
              ].includes(k)
              const props = {
                id: `studio-${k}`,
                value: data[k] ?? "",
                onChange: (e: { target: { value: string } }) =>
                  patch(k, e.target.value),
              }
              return (
                <div
                  key={k}
                  className={long || k === "url" ? "col-span-full" : ""}
                >
                  <label htmlFor={props.id}>{label}</label>
                  {options ? (
                    <select
                      className="w-full border rounded-md bg-background h-9 px-2"
                      {...props}
                    >
                      {options.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  ) : long ? (
                    <textarea
                      className="w-full border rounded-md p-3 bg-background"
                      rows={k === "headline" ? 2 : 4}
                      maxLength={k === "notes" ? 4000 : 6000}
                      {...props}
                    />
                  ) : (
                    <Input
                      {...props}
                      type={
                        numeric.includes(k)
                          ? "number"
                          : k === "url"
                            ? "url"
                            : k === "date"
                              ? "date"
                              : "text"
                      }
                      step={
                        !numeric.includes(k)
                          ? undefined
                          : ["qty", "weight", "orders"].includes(k)
                            ? 1
                            : 0.01
                      }
                      min={
                        !numeric.includes(k) ? undefined : k === "qty" ? 1 : 0
                      }
                      max={
                        !numeric.includes(k)
                          ? undefined
                          : percent.includes(k)
                            ? 100
                            : 9999999
                      }
                      maxLength={1000}
                    />
                  )}
                </div>
              )
            })}
            {kind === "pricing" && (
              <div className="col-span-full">
                <Pricing data={data} patch={patch} />
              </div>
            )}
            {kind === "listing" && (
              <div className="col-span-full space-y-2">
                <p className="text-xs text-muted-foreground">
                  点击后仅将商品资料与目标语言发给管理员配置的 AI
                  服务，并替换对应结果。请勿填写隐私信息。
                </p>
                <div className="flex gap-2 flex-wrap">
                  {(
                    [
                      "生成标题",
                      "生成描述",
                      "翻译原文",
                      "润色标题",
                      "提炼三条卖点",
                    ] as const
                  ).map((mode) => (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={ai.isPending || !data.notes?.trim()}
                      key={mode}
                      onClick={() =>
                        ai.mutate({
                          mode,
                          text: data.notes,
                          language: data.language as Prompt["language"],
                        })
                      }
                    >
                      {ai.isPending && ai.variables.mode === mode
                        ? "处理中…"
                        : mode}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </fieldset>
          <p className="font-semibold text-primary">{metric(kind, data)}</p>
          {!ro && (
            <div className="border-t pt-4 flex flex-wrap gap-2">
              <Button disabled={locked}>
                {id ? "保存修改" : `保存${tabs[kind]}`}
              </Button>
              {kind === "source" && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      locked ||
                      productLocked ||
                      !title ||
                      !data.sku ||
                      !data.cost
                    }
                    onClick={() => convert.mutate()}
                  >
                    转入商品库
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={locked}
                    onClick={() =>
                      reset("pricing", { cost: data.cost ?? "" }, title)
                    }
                  >
                    测算定价
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={locked}
                    onClick={() =>
                      reset(
                        "listing",
                        {
                          sku: data.sku ?? "",
                          notes: [title, data.spec, data.notes]
                            .filter(Boolean)
                            .join("\n"),
                        },
                        title,
                      )
                    }
                  >
                    创建文案
                  </Button>
                </>
              )}
              {kind === "creator" && (
                <Button
                  type="button"
                  disabled={locked || !title}
                  variant="outline"
                  onClick={() => reset("sample", { creator: title })}
                >
                  登记寄样
                </Button>
              )}
              {id && (
                <>
                  <Button
                    type="button"
                    disabled={locked}
                    variant="outline"
                    onClick={() => reset(kind, data, `${title} 副本`)}
                  >
                    复制为新记录
                  </Button>
                  <Button
                    type="button"
                    disabled={locked}
                    variant="ghost"
                    className="text-destructive ml-auto"
                    onClick={() => {
                      if (confirm("确定删除此记录？")) save.mutate(id)
                    }}
                  >
                    删除
                  </Button>
                </>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  )
}

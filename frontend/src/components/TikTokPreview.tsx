import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { ShopsService, type shopsTiktokPreviewData } from "@/client"
import { Button } from "@/components/ui/button"
import { extractErrorMessage } from "@/utils"
import { TikTokExercise } from "./TikTokExercise"

const markets = {
  MY: "马来西亚",
  TH: "泰国",
  VN: "越南",
  PH: "菲律宾",
  SG: "新加坡",
  ID: "印度尼西亚",
}
const scenarios = {
  normal: "正常分页",
  throttled: "首次限流",
  expired: "授权失效",
  repeat_cursor: "重复分页游标",
}
const status: Record<string, string> = {
  UNPAID: "未付款",
  AWAITING_SHIPMENT: "待发货",
  ACTIVATE: "在售",
}
export function TikTokPreview() {
  const [market, choose] = useState<keyof typeof markets>("MY")
  const [scenario, select] = useState<keyof typeof scenarios>("normal")
  const run = useMutation({
    mutationFn: async (query: shopsTiktokPreviewData["query"]) =>
      (await ShopsService.tiktokPreview({ query })).data,
    retry: false,
  })
  const data = run.data
  return (
    <section className="panel overflow-hidden text-sm">
      <div className="p-4 flex flex-wrap gap-3 items-center justify-between bg-teal-50/60 dark:bg-teal-950/30">
        <div>
          <h2 className="font-semibold">
            TikTok Shop API{" "}
            <span className="text-teal-700 dark:text-teal-300">· 模拟联调</span>
          </h2>
          <p className="text-muted-foreground text-xs mt-1">
            仅用虚构店铺，按本账号 SKU 比对。不会连接平台、写入订单或扣减库存。
          </p>
        </div>
        <fieldset disabled={run.isPending} className="flex flex-wrap gap-2">
          <select
            className="h-9 rounded-md px-2 border bg-background"
            aria-label="模拟站点"
            value={market}
            onChange={(e) => {
              choose(e.target.value as keyof typeof markets)
              run.reset()
            }}
          >
            {Object.entries(markets).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md px-2 border bg-background"
            aria-label="模拟场景"
            value={scenario}
            onChange={(e) => {
              select(e.target.value as keyof typeof scenarios)
              run.reset()
            }}
          >
            {Object.entries(scenarios).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <Button onClick={() => run.mutate({ market, scenario })}>
            {run.isPending ? "读取中…" : "运行模拟同步"}
          </Button>
        </fieldset>
      </div>
      {run.error && (
        <p role="alert" className="p-4 text-amber-700 dark:text-amber-300">
          模拟中止 · {extractErrorMessage(run.error)}
        </p>
      )}
      {data && (
        <div className="p-4 space-y-3">
          <div className="flex justify-between gap-2 items-center">
            <strong>
              {data.shop_name} · 已读取 {data.pages} 页 · 重试 {data.retries} 次
            </strong>
            <button type="button" onClick={() => run.reset()}>
              收起结果
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="font-medium pb-2">
                平台商品 {data.products.length} · 匹配本地 SKU{" "}
                {data.matched.length}
              </h3>
              {data.products.map((p) => (
                <div className="border-t py-3" key={p.id}>
                  <div className="flex justify-between gap-2">
                    <strong>{p.title}</strong>
                    <span>{status[p.status] ?? p.status}</span>
                  </div>
                  {p.skus.map((s) => (
                    <p key={s.id} className="text-muted-foreground mt-1">
                      {s.seller_sku || "无商家编码"} · 平台库存{" "}
                      {s.inventory?.length
                        ? s.inventory.reduce((n, w) => n + w.quantity, 0)
                        : "未知"}{" "}
                      ·{" "}
                      {s.seller_sku && data.matched.includes(s.seller_sku)
                        ? "已匹配"
                        : "待配对"}
                    </p>
                  ))}
                </div>
              ))}
            </div>
            <div>
              <h3 className="font-medium pb-2">
                平台订单 {data.orders.length}
              </h3>
              {data.orders.map((o) => (
                <div className="border-t py-3" key={o.id}>
                  <div className="flex justify-between gap-2">
                    <strong>
                      #{o.id} · {o.payment.currency} {o.payment.total_amount}
                    </strong>
                    <span>{status[o.status] ?? o.status}</span>
                  </div>
                  <p className="text-muted-foreground mt-1">
                    {o.line_items
                      .map((item) => item.seller_sku || item.sku_id)
                      .join("、")}
                  </p>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            模拟授权店铺 → 分页读取商品 → 获取商品详情与库存 →
            分页读取订单。切换场景可测试异常处理。
          </p>
        </div>
      )}
      <TikTokExercise key={market} market={market} />
    </section>
  )
}

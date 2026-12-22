import { useMutation } from "@tanstack/react-query"
import { type Exercise, ShopsService } from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLocked } from "@/hooks/useLocked"
import { extractErrorMessage } from "@/utils"

const faults = {
  none: "正常流程",
  state: "授权回调不匹配",
  expired_refresh: "刷新令牌过期",
  wrong_warehouse: "仓库回读不匹配",
  bad_signature: "通知正文被改动",
}
const delivery: Record<string, string> = {
  accepted: "已接收",
  duplicate: "重复通知已忽略",
  stale: "旧状态已忽略",
}
export function TikTokExercise({ market }: { market: Exercise["market"] }) {
  const locked = useLocked("shops")
  const run = useMutation({
    mutationFn: async (body: Exercise) =>
      (await ShopsService.tiktokExercise({ body })).data,
    retry: false,
  })
  const result = run.data
  return (
    <details className="border-t p-4">
      <summary className="cursor-pointer font-medium">
        授权、刊登与库存演练
      </summary>
      <p className="text-xs text-muted-foreground my-3">
        使用上方站点 {market}
        ，独立运行一次模拟流程。类目、主图、售价和仓库使用样例值，订单通知来自另一笔样例订单。每次运行后清空模拟店铺。
      </p>
      <form
        onChange={() => run.reset()}
        onSubmit={(e) => {
          e.preventDefault()
          const values = new FormData(e.currentTarget)
          run.mutate({
            market,
            title: String(values.get("title")),
            sku: String(values.get("sku")),
            initial: Number(values.get("initial")),
            target: Number(values.get("target")),
            fault: values.get("fault") as Exercise["fault"],
          })
        }}
      >
        <fieldset
          disabled={locked || run.isPending}
          className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div>
            <label htmlFor="demo-title">模拟商品名</label>
            <Input
              id="demo-title"
              name="title"
              defaultValue="便携保温杯"
              maxLength={150}
              required
            />
          </div>
          <div>
            <label htmlFor="demo-sku">模拟 SKU</label>
            <Input
              id="demo-sku"
              name="sku"
              pattern="[A-Za-z0-9_\-]+"
              title="使用英文、数字、下划线或短横线"
              maxLength={64}
              defaultValue="DEMO-FLASK"
              required
            />
          </div>
          <div>
            <label htmlFor="demo-initial">刊登库存</label>
            <Input
              id="demo-initial"
              name="initial"
              type="number"
              min={0}
              max={999999}
              defaultValue={12}
              required
            />
          </div>
          <div>
            <label htmlFor="demo-target">目标库存</label>
            <Input
              id="demo-target"
              name="target"
              type="number"
              min={0}
              max={999999}
              defaultValue={5}
              required
            />
          </div>
          <div>
            <label htmlFor="demo-fault">演练场景</label>
            <select
              id="demo-fault"
              name="fault"
              className="bg-background rounded-md border h-9 w-full"
            >
              {Object.entries(faults).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit">
            {run.isPending ? "演练中…" : "运行离线演练"}
          </Button>
        </fieldset>
      </form>
      {locked && <p>当前账号没有店铺操作权限</p>}
      {run.error && (
        <p className="mt-3 text-amber-700 dark:text-amber-300" role="alert">
          演练中止 · {extractErrorMessage(run.error)}
        </p>
      )}
      {result && (
        <div
          className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
          aria-live="polite"
        >
          {[
            [
              "01　店铺授权",
              result.shop,
              result.refreshed ? "回调已校验 · 令牌已续期" : "未续期",
            ],
            [
              "02　商品刊登",
              result.product.title,
              `${result.product.skus[0].seller_sku} · ${result.product.status === "PENDING" ? "模拟待审核" : result.product.status}`,
            ],
            [
              "03　库存回读",
              `${result.initial} → ${result.product.skus[0].inventory?.[0]?.quantity} 件`,
              "平台回读与目标一致",
            ],
            [
              "04　订单通知",
              `#${result.order_id} · ${result.order_status === "AWAITING_SHIPMENT" ? "待发货" : result.order_status}`,
              result.deliveries.map((k) => delivery[k] ?? k).join(" · "),
            ],
          ].map(([step, title, note]) => (
            <div className="rounded-lg bg-muted/50 p-3 break-all" key={step}>
              <p className="text-xs text-muted-foreground">{step}</p>
              <p className="font-semibold my-1">{title}</p>
              <p className="text-xs text-teal-700 dark:text-teal-300">{note}</p>
            </div>
          ))}
        </div>
      )}
    </details>
  )
}

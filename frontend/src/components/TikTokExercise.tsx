import { useMutation } from "@tanstack/react-query"
import { useRef, useState } from "react"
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
  const [rowIds, setRows] = useState([1])
  const serial = useRef(1)
  const [warning, warn] = useState("")
  function reset() {
    run.reset()
    warn("")
  }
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
        onChange={reset}
        onSubmit={(e) => {
          e.preventDefault()
          const values = new FormData(e.currentTarget)
          const rows = rowIds.map((id) => ({
            sku: String(values.get(`sku-${id}`)).trim(),
            spec: String(values.get(`spec-${id}`)).trim(),
            initial: Number(values.get(`initial-${id}`)),
            target: Number(values.get(`target-${id}`)),
          }))
          const title = String(values.get("title")).trim()
          if (!title || rows.some((r) => !r.spec))
            return warn("请填写商品名和每行规格")
          if (
            new Set(rows.map((r) => r.sku.toUpperCase())).size !== rows.length
          )
            return warn("模拟 SKU 编码不能重复")
          if (
            new Set(rows.map((r) => r.spec.toUpperCase())).size !== rows.length
          )
            return warn("规格名称不能重复")
          run.mutate({
            market,
            title,
            ...rows[0],
            additional: rows.slice(1),
            fault: values.get("fault") as Exercise["fault"],
          })
        }}
      >
        <fieldset
          disabled={locked || run.isPending}
          className="space-y-3 min-w-0"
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
          <div className="space-y-2">
            {rowIds.map((id, index) => (
              <div
                key={id}
                className="grid gap-2 grid-cols-2 sm:grid-cols-[1fr_1.4fr_1fr_1fr_auto] items-end p-3 rounded-lg bg-muted/40"
              >
                <div>
                  <label htmlFor={`spec-${id}`}>规格名称</label>
                  <Input
                    id={`spec-${id}`}
                    name={`spec-${id}`}
                    defaultValue={
                      id === 1 ? "海蓝" : id === 2 ? "米白" : `款式 ${id}`
                    }
                    maxLength={60}
                    required
                  />
                </div>
                <div>
                  <label htmlFor={`sku-${id}`}>模拟 SKU</label>
                  <Input
                    id={`sku-${id}`}
                    name={`sku-${id}`}
                    pattern="[A-Za-z0-9_\-]+"
                    title="使用英文、数字、下划线或短横线"
                    maxLength={64}
                    defaultValue={id === 1 ? "DEMO-FLASK" : `DEMO-FLASK-${id}`}
                    required
                  />
                </div>
                <div>
                  <label htmlFor={`initial-${id}`}>刊登库存</label>
                  <Input
                    id={`initial-${id}`}
                    name={`initial-${id}`}
                    type="number"
                    min={0}
                    max={999999}
                    defaultValue={id === 1 ? 12 : 8}
                    required
                  />
                </div>
                <div>
                  <label htmlFor={`target-${id}`}>目标库存</label>
                  <Input
                    id={`target-${id}`}
                    name={`target-${id}`}
                    type="number"
                    min={0}
                    max={999999}
                    defaultValue={id === 1 ? 5 : 8}
                    required
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`移除规格 ${index + 1}`}
                  disabled={rowIds.length === 1}
                  onClick={() => {
                    reset()
                    setRows(rowIds.filter((n) => n !== id))
                  }}
                >
                  移除
                </Button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <Button
              type="button"
              variant="outline"
              disabled={rowIds.length >= 20}
              onClick={() => {
                reset()
                setRows([...rowIds, ++serial.current])
              }}
            >
              添加模拟规格（{rowIds.length}/20）
            </Button>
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
          </div>
          <p className="text-xs text-muted-foreground">
            目标为 0
            表示清空该规格库存。与刊登数量相同的规格会跳过更新，仍参与回读核对。
          </p>
        </fieldset>
      </form>
      {warning && (
        <p role="alert" className="mt-3 text-amber-700">
          {warning}
        </p>
      )}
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
              `${result.rows.length} 个 SKU · ${result.product.status === "PENDING" ? "模拟待审核" : result.product.status}`,
            ],
            [
              "03　库存回读",
              `${result.rows.filter((r) => r.actual !== r.initial).length} 项变更 · ${result.rows.length} 项核对`,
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
          <div className="sm:col-span-2 xl:col-span-4 divide-y">
            {result.rows.map((row) => (
              <div
                key={row.platform_id}
                className="grid sm:grid-cols-4 gap-1 py-2 break-all"
              >
                <strong>
                  {row.spec} · {row.sku}
                </strong>
                <span className="text-muted-foreground">
                  平台 SKU {row.platform_id}
                </span>
                <span className="tabular-nums">
                  {row.initial} → {row.actual} 件
                </span>
                <span className="text-teal-700 dark:text-teal-300">
                  {row.initial === row.actual
                    ? "未修改"
                    : row.actual === 0
                      ? "已清零"
                      : "已更新"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </details>
  )
}

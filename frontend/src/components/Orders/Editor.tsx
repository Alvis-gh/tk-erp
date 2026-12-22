import { useMutation, useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Download, Plus, Trash2 } from "lucide-react"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import {
  InventoryService,
  type OrderBatch,
  type OrderInput,
  OrdersService,
  PurchasesService,
} from "@/client"
import { OrderRate } from "@/components/Fx"
import { Button } from "@/components/ui/button"
import {
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useDirectoryContext } from "@/components/Workspace"
import { useWarehouses, warehouseSelect } from "@/hooks/useWarehouses"
import { handleError } from "@/utils"

export const amount = (n: number) => (n / 100).toFixed(2)
export const cents = (s: string) => Math.round(Number(s) * 100)
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
const curr = [
  "CNY",
  "USD",
  "MYR",
  "SGD",
  "THB",
  "PHP",
  "VND",
  "IDR",
  "GBP",
  "EUR",
] as const
const blank = () => ({ sku: "", price: "", qty: "1" })
export const labels = {
  manual: "手动录单",
  simulation: "模拟订单",
  excel: "Excel 导入",
}
export function Editor({
  mode,
  pending,
  save,
}: {
  mode: OrderBatch["mode"]
  pending: boolean
  save: (batch: OrderBatch) => void
}) {
  const { all, current, user } = useDirectoryContext()
  const sites = useWarehouses()
  const [shopId, setShop] = useState(current?.id ?? all[0]?.id ?? "")
  const [site, setSite] = useState("")
  const warehouse_id = site || sites.data?.[0]?.id || ""
  const shop = all.find((s) => s.id === shopId)
  const [day, setDay] = useState<string>()
  const [currency, setCurrency] = useState<OrderInput["currency"]>("CNY")
  const [rows, setRows] = useState([blank()])
  const [number] = useState(
    () => (mode === "simulation" ? "SIM-" : "SO-") + Date.now(),
  )
  const [fileKey, setFileKey] = useState(0)
  const [preview, setPreview] = useState<OrderInput[]>([])
  const skus = useQuery({
    queryKey: ["purchase-skus", user?.id],
    queryFn: async () => PurchasesService.listSkus().then((r) => r.data),
    enabled: mode !== "excel",
  })
  const stock = useQuery({
    queryKey: ["inventory", user?.id, warehouse_id, "stock"],
    enabled: !!warehouse_id && mode === "manual",
    queryFn: async () =>
      (await InventoryService.balances({ path: { warehouse_id } })).data,
  })
  const available = new Map(stock.data?.map((v) => [v.id, v.available]))
  const options = (skus.data ?? []).filter((v) => v.owner_id === shop?.owner_id)
  const parse = useMutation({
    mutationFn: async (file: File) =>
      (await OrdersService.preview({ body: { file } })).data,
    onSuccess: setPreview,
    onError: handleError.bind(toast.error),
  })
  const template = useMutation({
    mutationFn: async () =>
      download(
        (await OrdersService.downloadTemplate({ responseType: "blob" }))
          .data as Blob,
        "TK-ERP-订单模板.xlsx",
      ),
    onError: handleError.bind(toast.error),
  })
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!shopId || !warehouse_id || pending) return
    const fd = new FormData(e.currentTarget)
    const get = (k: string) => String(fd.get(k) ?? "").trim()
    if (mode === "excel") {
      if (preview.length)
        save({ shop_id: shopId, warehouse_id, mode, orders: preview })
      return
    }
    const lines = rows.map((r) => ({
      code: r.sku,
      quantity: Number(r.qty),
      price_cents: cents(r.price),
    }))
    if (
      !get("number") ||
      lines.some((l) => !options.some((v) => v.code === l.code))
    )
      return toast.error("请填写单号并选择 SKU")
    save({
      shop_id: shopId,
      warehouse_id,
      mode,
      orders: [
        {
          number: get("number"),
          ordered_at: get("placed")
            ? new Date(`${get("placed")}+08:00`).toISOString()
            : null,
          currency,
          rate_e8:
            currency === "CNY"
              ? 100000000
              : Math.round(Number(get("rate")) * 100000000),
          fee_cents: cents(get("fee")),
          shipping_cents: cents(get("shipping")),
          lines,
        },
      ],
    })
  }
  const select = `${warehouseSelect} w-full mt-1`
  return (
    <DialogContent className="sm:max-w-3xl max-h-[90dvh] overflow-y-auto">
      <DialogTitle>{labels[mode]}</DialogTitle>
      <DialogDescription>
        {mode === "simulation"
          ? "练习发货、签收和售后。模拟单不占库存，不计入经营报表。"
          : "提交后将预占所选仓库的可用库存，发货后扣减。"}
      </DialogDescription>
      {!all.length ? (
        <Link className="underline" to="/shops">
          先登记一家本地店铺，无需平台授权 →
        </Link>
      ) : (
        <form onSubmit={submit} className="space-y-4 min-w-0 text-sm">
          <div className="grid sm:grid-cols-2 gap-3">
            <label htmlFor="shop">
              店铺
              <select
                id="shop"
                className={select}
                required
                value={shopId}
                onChange={(e) => {
                  setShop(e.target.value)
                  setRows([blank()])
                }}
              >
                {all.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.market}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="warehouse">
              发货仓
              <select
                className={select}
                id="warehouse"
                required
                value={warehouse_id}
                onChange={(e) => setSite(e.target.value)}
              >
                {sites.data?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {sites.isError && (
            <Button type="button" onClick={() => sites.refetch()}>
              重试加载仓库
            </Button>
          )}
          {mode === "excel" ? (
            <>
              <div className="rounded-lg bg-muted/60 p-4 space-y-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={template.isPending}
                  onClick={() => template.mutate()}
                >
                  <Download />
                  下载订单模板
                </Button>
                <p>
                  仅支持 .xlsx，每个文件限同一店铺和仓库，最大 2 MB、200 单、500
                  行。同单多行的费用只计算一次。
                </p>
                <Input
                  key={fileKey}
                  aria-label="选择订单文件"
                  type="file"
                  accept=".xlsx"
                  disabled={parse.isPending}
                  onChange={(e) => {
                    setPreview([])
                    const f = e.target.files?.[0]
                    if (f) {
                      if (f.size > 2000000) {
                        setFileKey((v) => v + 1)
                        return toast.error("文件不能超过 2 MB")
                      }
                      parse.mutate(f)
                    }
                  }}
                />
              </div>
              {parse.isPending && <p>正在检查工作簿…</p>}
              {preview.length > 0 && (
                <div className="max-h-64 overflow-auto divide-y">
                  {preview.map((o) => (
                    <div key={o.number} className="py-2 break-all">
                      <strong>{o.number}</strong>{" "}
                      {o.ordered_at &&
                        new Date(o.ordered_at).toLocaleString("zh-CN", {
                          timeZone: "Asia/Shanghai",
                        })}{" "}
                      · {o.currency}{" "}
                      {amount(
                        o.lines.reduce(
                          (n, l) => n + l.price_cents * l.quantity,
                          0,
                        ),
                      )}
                      <p className="text-muted-foreground">
                        {o.lines
                          .map((l) => `${l.code} × ${l.quantity}`)
                          .join("，")}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-[2fr_1fr_1fr]">
                <label htmlFor="placed" className="col-span-full">
                  下单时间（北京时间，留空使用当前时间）
                  <Input
                    name="placed"
                    id="placed"
                    type="datetime-local"
                    onChange={(e) =>
                      setDay(e.target.value.slice(0, 10) || undefined)
                    }
                  />
                </label>
                <label htmlFor="number" className="col-span-2 sm:col-span-1">
                  订单号
                  <Input
                    id="number"
                    name="number"
                    required
                    maxLength={80}
                    defaultValue={number}
                  />
                </label>
                <label htmlFor="currency">
                  结算币种
                  <select
                    className={`${warehouseSelect} w-full`}
                    id="currency"
                    value={currency}
                    onChange={(e) =>
                      setCurrency(e.target.value as OrderInput["currency"])
                    }
                  >
                    {curr.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                {currency === "CNY" ? (
                  <label htmlFor="rate">
                    汇率（兑人民币）
                    <Input id="rate" name="rate" value="1" readOnly />
                  </label>
                ) : (
                  <OrderRate
                    key={currency + (day ?? "")}
                    currency={currency}
                    day={day}
                  />
                )}
              </div>
              {skus.isError ? (
                <Button type="button" onClick={() => skus.refetch()}>
                  重试加载 SKU
                </Button>
              ) : skus.data && !options.length ? (
                <Link className="block text-primary underline" to="/products">
                  此店铺所属账号还没有商品，请先创建 SKU →
                </Link>
              ) : null}
              {rows.map((r, i) => {
                const patch = (v: Partial<typeof r>) =>
                  setRows(rows.map((a, j) => (i === j ? { ...a, ...v } : a)))
                return (
                  <div
                    key={i.toString()}
                    className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_86px_120px_auto] gap-2 items-end bg-muted/60 p-3 rounded-lg"
                  >
                    <label
                      htmlFor={`sku${i}`}
                      className="col-span-2 sm:col-span-1 min-w-0"
                    >
                      商品 / SKU
                      <select
                        id={`sku${i}`}
                        className={select}
                        required
                        value={r.sku}
                        onChange={(e) => patch({ sku: e.target.value })}
                      >
                        <option value="">选择规格</option>
                        {options.map((v) => (
                          <option
                            key={v.id}
                            value={v.code}
                            disabled={rows.some(
                              (other) => other !== r && other.sku === v.code,
                            )}
                          >
                            {v.code} · {v.name} · {v.spec}
                            {mode === "manual"
                              ? ` · 可用 ${available.get(v.id) ?? "…"}`
                              : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label htmlFor={`qty${i}`}>
                      数量
                      <Input
                        id={`qty${i}`}
                        type="number"
                        min="1"
                        step="1"
                        required
                        max="50000"
                        value={r.qty}
                        onChange={(e) => patch({ qty: e.target.value })}
                      />
                    </label>
                    <label htmlFor={`price${i}`}>
                      单价（{currency}）
                      <Input
                        id={`price${i}`}
                        type="number"
                        min="0.01"
                        step="0.01"
                        max="9999999.99"
                        required
                        value={r.price}
                        onChange={(e) => patch({ price: e.target.value })}
                      />
                    </label>
                    <Button
                      size="icon"
                      aria-label="移除明细"
                      variant="ghost"
                      type="button"
                      disabled={rows.length === 1}
                      onClick={() => setRows(rows.filter((a) => a !== r))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rows.length >= Math.min(50, options.length)}
                onClick={() => setRows([...rows, blank()])}
              >
                <Plus />
                添加明细
              </Button>
              <div className="grid grid-cols-2 gap-3">
                {[
                  ["fee", "平台费"],
                  ["shipping", "运费"],
                ].map(([key, label]) => (
                  <label key={key} htmlFor={key}>
                    {label}（人民币元）
                    <Input
                      id={key}
                      name={key}
                      type="number"
                      min="0"
                      max="9999999.99"
                      step="0.01"
                      defaultValue="0"
                      required
                    />
                  </label>
                ))}
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-3 items-center justify-between border-t pt-4">
            <strong>
              {mode === "excel"
                ? `预览 ${preview.length} 单`
                : `${currency} ${amount(rows.reduce((n, r) => n + Number(r.qty) * cents(r.price), 0))}`}
            </strong>
            <Button
              disabled={
                !warehouse_id ||
                pending ||
                parse.isPending ||
                (mode === "excel" ? !preview.length : !options.length)
              }
            >
              {mode === "excel"
                ? "确认导入"
                : mode === "simulation"
                  ? "创建模拟单"
                  : "创建订单"}
            </Button>
          </div>
        </form>
      )}
    </DialogContent>
  )
}

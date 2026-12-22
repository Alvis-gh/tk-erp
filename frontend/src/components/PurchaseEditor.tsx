import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Plus, Trash2 } from "lucide-react"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import {
  type PurchaseInput,
  PurchasesService,
  type SupplierPublic,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import useAuth from "@/hooks/useAuth"
import { useWarehouses } from "@/hooks/useWarehouses"

export const yuan = (cents: number) => `¥${(cents / 100).toFixed(2)}`
const selectClass =
  "h-9 w-full rounded-md border bg-background px-2 text-sm min-w-0"
const blank = () => ({ sku: "", qty: "1", price: "" })
type Draft = ReturnType<typeof blank>
const cents = (price: string) => Math.round(Number(price) * 100)

export function PurchaseEditor({
  suppliers,
  save,
  pending,
}: {
  suppliers: SupplierPublic[]
  save: (data: PurchaseInput) => void
  pending: boolean
}) {
  const { user } = useAuth()
  const warehouses = useWarehouses()
  const [supplier, setSupplier] = useState("")
  const [rows, setRows] = useState([blank()])
  const {
    data: skus,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["purchase-skus", user?.id],
    queryFn: async () => (await PurchasesService.listSkus()).data,
    staleTime: 0,
  })
  const owner = suppliers.find((s) => s.id === supplier)?.owner_id
  const options = skus?.filter((v) => v.owner_id === owner) ?? []
  const total = rows.reduce((sum, r) => sum + Number(r.qty) * cents(r.price), 0)
  const patch = (index: number, values: Partial<Draft>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...values } : r)))
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (
      !supplier ||
      !rows.length ||
      rows.some((r) => !options.some((v) => v.id === r.sku))
    )
      return toast.error("请选择有效的供应商和 SKU")
    save({
      supplier_id: supplier,
      warehouse_id:
        String(new FormData(e.currentTarget).get("destination") ?? "") || null,
      notes: String(new FormData(e.currentTarget).get("notes") ?? ""),
      lines: rows.map((r) => ({
        variant_id: r.sku,
        quantity: Number(r.qty),
        price_cents: cents(r.price),
      })),
    })
  }
  return (
    <DialogContent className="sm:max-w-3xl max-h-[90dvh] overflow-y-auto">
      <DialogTitle>新建采购单</DialogTitle>
      <DialogDescription>
        单价默认取商品采购成本，可单独修改。确认收货后才会增加库存。
      </DialogDescription>
      <form className="space-y-4 min-w-0 text-sm" onSubmit={submit}>
        <label htmlFor="vendor">供应商</label>
        <select
          className={selectClass}
          id="vendor"
          required
          value={supplier}
          onChange={(e) => {
            if (
              rows.some((r) => r.sku) &&
              !confirm("切换供应商将清空已选明细，继续吗？")
            )
              return
            setSupplier(e.target.value)
            setRows([blank()])
          }}
        >
          <option value="">选择供应商</option>
          {suppliers.map((s) => (
            <option value={s.id} key={s.id}>
              {s.name}
              {user?.is_superuser ? ` · ${s.owner_name}` : ""}
            </option>
          ))}
        </select>
        <label htmlFor="destination">计划入库仓（选填）</label>
        <select className={selectClass} id="destination" name="destination">
          <option value="">暂不分仓，首次收货时确定</option>
          {warehouses.data?.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          指定后锁定仓库，待收货数量计入本仓在途。
        </p>
        {isError ? (
          <Button type="button" variant="outline" onClick={() => refetch()}>
            重新加载 SKU
          </Button>
        ) : supplier && skus && !options.length ? (
          <p className="p-4 bg-muted rounded-lg">
            供应商所属账号还没有商品。
            <Link className="text-primary underline" to="/products">
              前往商品库
            </Link>
          </p>
        ) : null}
        {rows.map((r, i) => (
          <div
            key={i.toString()}
            className="grid gap-2 grid-cols-2 sm:grid-cols-[minmax(0,1fr)_90px_110px_auto] items-end bg-muted/50 p-3 rounded-lg"
          >
            <div className="col-span-2 sm:col-span-1 min-w-0">
              <label htmlFor={`sku${i}`}>商品 / SKU</label>
              <select
                id={`sku${i}`}
                className={selectClass}
                required
                value={r.sku}
                disabled={!options.length}
                onChange={(e) => {
                  const v = options.find((v) => v.id === e.target.value)
                  patch(i, {
                    sku: e.target.value,
                    price: v ? (v.cost_cents / 100).toFixed(2) : "",
                  })
                }}
              >
                <option value="">请选择 SKU</option>
                {options.map((v) => (
                  <option
                    key={v.id}
                    value={v.id}
                    disabled={rows.some(
                      (other) => other !== r && other.sku === v.id,
                    )}
                  >
                    {v.code} · {v.name} · {v.spec}
                  </option>
                ))}
              </select>
            </div>
            <label htmlFor={`qty${i}`}>
              采购数量
              <Input
                id={`qty${i}`}
                type="number"
                required
                min={1}
                max={50000}
                step={1}
                value={r.qty}
                onChange={(e) => patch(i, { qty: e.target.value })}
              />
            </label>
            <label htmlFor={`price${i}`}>
              单价（元）
              <Input
                id={`price${i}`}
                type="number"
                required
                min="0"
                step="0.01"
                max="9999999.99"
                value={r.price}
                onChange={(e) => patch(i, { price: e.target.value })}
              />
            </label>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="移除明细"
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((row) => row !== r))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= Math.min(100, options.length)}
          onClick={() => setRows([...rows, blank()])}
        >
          <Plus />
          添加明细
        </Button>
        <Input
          name="notes"
          maxLength={300}
          aria-label="采购备注"
          placeholder="采购备注（选填）"
        />
        <div className="flex flex-wrap gap-3 justify-between items-center pt-4 border-t">
          <span>
            合计 <strong className="text-lg tabular-nums">{yuan(total)}</strong>
          </span>
          <Button disabled={pending || !options.length}>创建采购单</Button>
        </div>
      </form>
    </DialogContent>
  )
}

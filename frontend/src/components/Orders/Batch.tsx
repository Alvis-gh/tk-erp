import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { OrdersService, type SalePublic } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useWarehouses } from "@/hooks/useWarehouses"
import { handleError } from "@/utils"
export function Batch({ sales }: { sales: SalePublic[] }) {
  const [open, set] = useState(false)
  const [numbers, update] = useState<Record<string, string>>({})
  const sites = useWarehouses()
  function close(value: boolean) {
    set(value)
    update({})
  }
  const cache = useQueryClient()
  const rows = sales.filter(
    (s) => s.mode !== "simulation" && s.status === "pending",
  )
  const chosen = rows.filter((row) => numbers[row.id]?.trim())
  const picks = new Map<
    string,
    { site: string; code: string; spec: string; qty: number }
  >()
  for (const s of chosen)
    for (const line of s.lines) {
      const key = `${s.warehouse_id}/${line.variant_id}`
      const site =
        sites.data?.find((w) => w.id === s.warehouse_id)?.name ?? s.warehouse_id
      picks.set(key, {
        site,
        code: line.code,
        spec: line.spec,
        qty: (picks.get(key)?.qty ?? 0) + line.quantity,
      })
    }
  const save = useMutation({
    mutationFn: async (fields: FormData) => {
      const items = rows
        .filter((s) => String(fields.get(s.id) ?? "").trim())
        .map((s) => ({
          id: s.id,
          carrier: String(fields.get("carrier")),
          tracking: String(fields.get(s.id)).trim(),
        }))
      if (!items.length) throw new Error("至少填写一个运单号")
      return (await OrdersService.dispatch({ body: { items } })).data
    },
    onSuccess: ({ message }) => {
      toast.success(message)
      close(false)
      for (const key of ["orders", "products", "inventory", "reports"])
        cache.invalidateQueries({ queryKey: [key] })
    },
    onError: handleError.bind(toast.error),
  })
  return (
    <Dialog open={open} onOpenChange={close}>
      <Button
        disabled={!rows.length}
        variant="outline"
        onClick={() => set(true)}
      >
        批量发货
      </Button>
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogTitle>批量发货</DialogTitle>
        <DialogDescription>
          当前页正式待发货单，留空跳过。确认后扣减实物库存，仅本地登记。
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate(new FormData(e.currentTarget))
          }}
        >
          <Input name="carrier" placeholder="物流商" required maxLength={80} />
          {rows.map((s) => (
            <div key={s.id}>
              <label htmlFor={s.id}>
                {s.number} · {s.lines[0].code}
              </label>
              <Input
                value={numbers[s.id] ?? ""}
                onChange={(e) => update({ ...numbers, [s.id]: e.target.value })}
                id={s.id}
                name={s.id}
                placeholder="输入运单号"
                maxLength={100}
              />
            </div>
          ))}
          {chosen.length > 0 && (
            <section className="rounded-lg bg-muted/60 p-3 text-sm space-y-2">
              <h3 className="font-medium">拣货汇总 · {chosen.length} 单</h3>
              {Array.from(picks.entries())
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([key, item]) => (
                  <p key={key}>
                    {item.site} · {item.code} · {item.spec} × {item.qty}
                  </p>
                ))}
              <h3 className="font-medium">分拣与包装复核</h3>
              {chosen.map((s) => (
                <div key={`${s.id}:${numbers[s.id]}`} className="border-t py-2">
                  <strong>
                    {s.number} → {numbers[s.id]}
                  </strong>
                  {s.lines.map((line) => (
                    <label key={line.variant_id} className="block">
                      <input type="checkbox" required /> 已验货 · {line.code} ·{" "}
                      {line.spec} × {line.quantity}
                    </label>
                  ))}
                  <label>
                    <input type="checkbox" required /> 已核对包装与运单
                  </label>
                </div>
              ))}
            </section>
          )}
          <Button disabled={save.isPending || !chosen.length}>
            确认批量发货
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

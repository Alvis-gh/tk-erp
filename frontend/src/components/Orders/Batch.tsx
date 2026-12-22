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
import { handleError } from "@/utils"
export function Batch({ sales }: { sales: SalePublic[] }) {
  const [open, set] = useState(false)
  const cache = useQueryClient()
  const rows = sales.filter(
    (s) => s.mode !== "simulation" && s.status === "pending",
  )
  const save = useMutation({
    mutationFn: async (fields: FormData) => {
      const items = rows
        .filter((s) => String(fields.get(s.id)).trim())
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
      set(false)
      for (const key of ["orders", "products", "inventory", "reports"])
        cache.invalidateQueries({ queryKey: [key] })
    },
    onError: handleError.bind(toast.error),
  })
  return (
    <Dialog open={open} onOpenChange={set}>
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
                id={s.id}
                name={s.id}
                placeholder="输入运单号"
                maxLength={100}
              />
            </div>
          ))}
          <Button disabled={save.isPending}>确认批量发货</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

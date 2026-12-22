import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { type BatchSpecs, ProductsService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { handleError } from "@/utils"

export function BatchEdit({
  ids,
  clear,
}: {
  ids: string[]
  clear: () => void
}) {
  const [open, setOpen] = useState(false)
  const cache = useQueryClient()
  const task = useMutation({
    mutationFn: (body: BatchSpecs) => ProductsService.batchSpecs({ body }),
    onError: handleError.bind(toast.error),
    onSuccess: () => {
      setOpen(false)
      clear()
      for (const k of ["products", "purchase-skus", "inventory"])
        cache.invalidateQueries({ queryKey: [k] })
      toast.success("批量修改成功")
    },
  })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        className="text-teal-700 dark:text-teal-300 hover:underline"
        onClick={() => setOpen(true)}
      >
        批量改成本和重量、品牌、标签
      </button>
      <DialogContent>
        <DialogTitle>批量修改 {ids.length} 款商品</DialogTitle>
        <DialogDescription>
          覆盖所选商品的全部 SKU，留空的字段保持不变。历史订单成本不受影响。
        </DialogDescription>
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            const cost = fd.get("cost"),
              weight = fd.get("weight")
            const brand = String(fd.get("brand") ?? "").trim(),
              tags = String(fd.get("tags") ?? "").trim()
            if (!cost && !weight && !brand && !tags)
              return toast.error("请至少填写一项")
            if (confirm(`确认修改这 ${ids.length} 款商品的全部规格？`))
              task.mutate({
                ids,
                brand,
                tags,
                cost_cents: cost ? Math.round(Number(cost) * 100) : null,
                weight_g: weight ? Number(weight) : null,
              })
          }}
        >
          <label htmlFor="BatchSpecs0">
            统一品牌
            <Input id="BatchSpecs0" name="brand" maxLength={80} />
          </label>
          <label htmlFor="BatchSpecs1">
            替换全部标签
            <Input id="BatchSpecs1" name="tags" maxLength={240} />
          </label>
          <label htmlFor="batch-cost">
            成本（元）
            <Input
              id="batch-cost"
              name="cost"
              type="number"
              step=".01"
              min={0}
              max={9999999.99}
            />
          </label>
          <label htmlFor="batch-weight">
            重量（克）
            <Input
              id="batch-weight"
              name="weight"
              type="number"
              min={0}
              max={10000000}
            />
          </label>
          <Button disabled={task.isPending}>提交修改</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

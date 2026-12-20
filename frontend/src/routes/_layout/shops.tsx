import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Plus, Store } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { type ShopCreate, type ShopPublic, ShopsService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/shops")({
  component: Shops,
  head: () => ({ meta: [{ title: "店铺管理 · TK-ERP" }] }),
})
const size = 15
function Shops() {
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<ShopPublic | null | undefined>(
    undefined,
  )
  const cache = useQueryClient()
  const result = useQuery({
    queryKey: ["shops", page],
    queryFn: async () =>
      (
        await ShopsService.readShops({
          query: { skip: page * size, limit: size },
        })
      ).data,
  })
  const rows = result.data?.data ?? []
  const change = useMutation({
    mutationFn: async (
      action: { body: ShopCreate; id?: string } | { remove: string },
    ) => {
      if ("remove" in action)
        await ShopsService.deleteShop({ path: { id: action.remove } })
      else if (action.id)
        await ShopsService.updateShop({
          path: { id: action.id },
          body: action.body,
        })
      else await ShopsService.createShop({ body: action.body })
    },
    onSuccess: (_, action) => {
      setEditing(undefined)
      if ("remove" in action && rows.length === 1 && page > 0) setPage(page - 1)
      if ("body" in action && !action.id) setPage(0)
      cache.invalidateQueries({ queryKey: ["shops"] })
      toast.success("remove" in action ? "已删除店铺档案" : "店铺档案已保存")
    },
    onError: handleError.bind(toast.error),
  })
  return (
    <section className="space-y-6">
      <div className="flex justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold">店铺管理</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            共 {result.data?.count ?? "—"} 家店铺 · 仅管理本地档案
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus />
          新增店铺
        </Button>
      </div>
      <div className="rounded-xl border bg-card overflow-x-auto">
        {result.isPending ? (
          <p className="p-8">正在加载…</p>
        ) : result.isError ? (
          <Button onClick={() => result.refetch()}>加载失败，点击重试</Button>
        ) : !rows.length ? (
          <div className="text-center py-20">
            <Store className="mx-auto mb-4 text-teal-600" size={36} />
            <h2 className="font-semibold">还没有店铺档案</h2>
            <p className="text-muted-foreground mt-2 text-sm">
              点击「新增店铺」，登记第一家 TikTok Shop。
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {[
                  "店铺名称",
                  "市场",
                  "店铺编号",
                  "平台授权",
                  "备注",
                  "操作",
                ].map((x) => (
                  <th className="p-4 font-medium" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr className="border-t" key={row.id}>
                  <td className="p-4 font-medium">{row.name}</td>
                  <td className="p-4">{row.market}</td>
                  <td className="p-4 font-mono">{row.shop_code}</td>
                  <td className="p-4">
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-1 text-xs">
                      未授权
                    </span>
                  </td>
                  <td className="p-4 max-w-52 truncate" title={row.notes ?? ""}>
                    {row.notes || "—"}
                  </td>
                  <td>
                    <Button variant="ghost" onClick={() => setEditing(row)}>
                      编辑
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-destructive"
                      disabled={change.isPending}
                      onClick={() => {
                        if (
                          confirm(
                            "确认删除「" +
                              row.name +
                              "」的本地档案？此操作无法撤销。",
                          )
                        )
                          change.mutate({ remove: row.id })
                      }}
                    >
                      删除
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {(page > 0 || (result.data?.count ?? 0) > size) && (
        <div className="flex justify-end items-center gap-4">
          <Button
            variant="outline"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </Button>
          第 {page + 1} 页
          <Button
            variant="outline"
            disabled={(page + 1) * size >= (result.data?.count ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </Button>
        </div>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open && !change.isPending) setEditing(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑店铺" : "新增店铺"}</DialogTitle>
            <DialogDescription>
              登记档案不会连接 TikTok。请勿填写密码或授权令牌。
            </DialogDescription>
          </DialogHeader>
          <form
            key={editing?.id ?? "new"}
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const get = (k: string) => String(f.get(k) ?? "").trim()
              change.mutate({
                id: editing?.id,
                body: {
                  name: get("name"),
                  shop_code: get("shop_code"),
                  market: get("market").toUpperCase(),
                  notes: get("notes"),
                },
              })
            }}
          >
            {(
              [
                ["name", "店铺名称", "店铺显示名称", 255],
                ["market", "市场代码", "如 US、GB、MY", 2],
                ["shop_code", "店铺编号", "同一市场内唯一", 80],
                ["notes", "备注", "选填", 255],
              ] as const
            ).map(([k, label, placeholder, max]) => (
              <label htmlFor={k} className="grid gap-2 text-sm" key={k}>
                {label}
                <Input
                  id={k}
                  name={k}
                  required={k !== "notes"}
                  maxLength={max}
                  pattern={
                    k === "market"
                      ? "[a-zA-Z]{2}"
                      : k === "notes"
                        ? undefined
                        : ".*\\S.*"
                  }
                  placeholder={placeholder}
                  defaultValue={editing?.[k] ?? ""}
                />
              </label>
            ))}
            <Button
              type="submit"
              className="w-full"
              disabled={change.isPending}
            >
              {change.isPending ? "正在保存…" : "保存档案"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}

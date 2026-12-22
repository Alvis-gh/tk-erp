import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { type ShopCreate, type ShopPublic, ShopsService } from "@/client"
import { TikTokPreview } from "@/components/TikTokPreview"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useLocked } from "@/hooks/useLocked"
import { handleError } from "@/utils"

export const Route = createFileRoute("/_layout/shops")({
  component: Shops,
  head: () => ({ meta: [{ title: "店铺管理 · TK-ERP" }] }),
})

import { ShopTable } from "@/components/ShopTable"
import { useDirectoryContext } from "@/components/Workspace"

function Shops() {
  const restricted = useLocked("shops")
  const { current, visible, result, select, user } = useDirectoryContext()
  const [editing, setEditing] = useState<ShopPublic | null | undefined>(
    undefined,
  )
  const cache = useQueryClient()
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
      if (
        ("remove" in action && action.remove === current?.id) ||
        ("body" in action && !action.id)
      )
        select("")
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
            共 {result.isPending ? "—" : visible.length} 家店铺 · 仅管理本地档案
          </p>
        </div>
        <Button disabled={restricted} onClick={() => setEditing(null)}>
          <Plus />
          新增店铺
        </Button>
      </div>
      <TikTokPreview />
      {result.isPending ? (
        <p>正在加载…</p>
      ) : result.isError ? (
        <Button onClick={() => result.refetch()}>加载失败，点击重试</Button>
      ) : (
        <ShopTable
          key={`${user?.id}:${current?.id ?? "all"}`}
          edit={setEditing}
          busy={restricted || change.isPending}
          remove={(row) => {
            if (confirm(`确认删除「${row.name}」的本地档案？此操作无法撤销。`))
              change.mutate({ remove: row.id })
          }}
        />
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

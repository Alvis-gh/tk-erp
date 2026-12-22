import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FilePenLine } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { type DraftSummary, type DraftWrite, ProductsService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { handleError } from "@/utils"

export function Drafts({
  userId,
  edit,
}: {
  userId?: string
  edit: (value: DraftWrite) => void
}) {
  const [open, setOpen] = useState(false)
  const [skip, setSkip] = useState(0)
  const cache = useQueryClient()
  const list = useQuery({
    queryKey: ["product-drafts", userId, skip],
    enabled: open && !!userId,
    queryFn: async () =>
      (await ProductsService.drafts({ query: { skip } })).data,
  })
  const task = useMutation({
    mutationFn: async ({
      item,
      remove,
    }: {
      item: DraftSummary
      remove: boolean
    }) => {
      const { id, revision } = item
      const args = { path: { id }, query: { revision } }
      if (remove) {
        await ProductsService.deleteDraft(args)
        return
      }
      return {
        ...(await ProductsService.readDraft(args)).data,
        draft: { id, revision },
      }
    },
    onSuccess: (draft) => {
      if (draft) {
        setOpen(false)
        edit(draft)
      } else {
        if (list.data?.length === 1) setSkip(Math.max(0, skip - 20))
        toast.success("已删除草稿")
      }
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ["product-drafts"] }),
    onError: handleError.bind(toast.error),
  })
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!task.isPending) setOpen(v)
      }}
    >
      <Button
        variant="outline"
        onClick={() => {
          setSkip(0)
          setOpen(true)
        }}
      >
        <FilePenLine />
        草稿箱
      </Button>
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogTitle>商品草稿箱</DialogTitle>
        <DialogDescription>
          只有你能查看。保存为商品后，草稿会自动移出。
        </DialogDescription>
        {list.isError ? (
          <Button onClick={() => list.refetch()}>重新加载</Button>
        ) : !list.data?.length ? (
          <p>{list.isPending ? "加载中…" : "暂无草稿"}</p>
        ) : (
          list.data.slice(0, 20).map((item) => (
            <div
              className="flex items-center gap-2 border-b pb-3 text-sm"
              key={item.id}
            >
              <div className="flex-1 min-w-0">
                <p className="font-semibold break-all">{item.title}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(item.updated_at.replace(/Z?$/, "Z")).toLocaleString(
                    "zh-CN",
                  )}
                </p>
              </div>
              <Button
                size="sm"
                disabled={task.isPending}
                onClick={() => task.mutate({ item, remove: false })}
              >
                继续编辑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={task.isPending}
                onClick={() => {
                  if (confirm("确认删除该草稿？"))
                    task.mutate({ item, remove: true })
                }}
              >
                删除
              </Button>
            </div>
          ))
        )}
        {(skip > 0 || (list.data?.length ?? 0) > 20) && (
          <div className="flex gap-2">
            <Button disabled={!skip} onClick={() => setSkip(skip - 20)}>
              上一页
            </Button>
            <Button
              disabled={(list.data?.length ?? 0) <= 20}
              onClick={() => setSkip(skip + 20)}
            >
              下一页
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

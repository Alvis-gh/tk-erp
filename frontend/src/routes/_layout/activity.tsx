import { useQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { StudioService } from "@/client"
import { Button } from "@/components/ui/button"
import useAuth from "@/hooks/useAuth"
export const Route = createFileRoute("/_layout/activity")({
  component: ActivityLog,
  head: () => ({ meta: [{ title: "操作日志 · TK-ERP" }] }),
})
const modules: Record<string, string> = {
  studio: "运营中心",
  orders: "销售订单",
  inventory: "库存管理",
  products: "商品库",
  shops: "店铺管理",
  purchases: "采购管理",
}
function ActivityLog() {
  const { user } = useAuth()
  const [skip, set] = useState(0)
  const q = useQuery({
    queryKey: ["activity", user?.id, skip],
    queryFn: async () =>
      (await StudioService.activity({ query: { skip } })).data,
    staleTime: 0,
  })
  return (
    <section className="space-y-4 text-sm">
      <h1 className="text-xl font-bold">操作日志</h1>
      <p>
        {user?.is_superuser ? "全部成员" : "本人"} ·
        仅记录已提交的业务变更。显示账号标识，不记录请求正文。
      </p>
      <div className="panel divide-y">
        {q.isError ? (
          <Button onClick={() => q.refetch()}>重新加载</Button>
        ) : !q.data?.length ? (
          <p className="p-6">{q.isPending ? "加载中…" : "暂无记录"}</p>
        ) : (
          q.data.slice(0, 50).map((row) => (
            <div
              key={row.id}
              className="grid gap-2 md:grid-cols-[180px_110px_1fr_110px] p-4"
            >
              <time>
                {new Date(row.created_at ?? "").toLocaleString("zh-CN")}
              </time>
              <strong>
                {modules[row.route.replace(/^\/api\/v1/, "").split("/")[1]] ??
                  "业务操作"}
              </strong>
              <code className="break-all">
                {row.method} {row.route}
              </code>
              <span title={row.actor}>{row.actor.slice(0, 8)}</span>
            </div>
          ))
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button disabled={!skip} onClick={() => set(skip - 50)}>
          上一页
        </Button>
        <Button disabled={q.data?.length !== 51} onClick={() => set(skip + 50)}>
          下一页
        </Button>
      </div>
    </section>
  )
}

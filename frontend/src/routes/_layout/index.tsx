import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowRight, Globe2, Store } from "lucide-react"
import { ShopsService } from "@/client"
import useAuth from "@/hooks/useAuth"
export const Route = createFileRoute("/_layout/")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "工作台 · TK-ERP" }] }),
})
function Dashboard() {
  const { user } = useAuth()
  const shops = useQuery({
    queryKey: ["shops", "recent"],
    queryFn: async () =>
      (await ShopsService.readShops({ query: { limit: 5 } })).data,
  })
  return (
    <section className="space-y-7">
      <div>
        <h1 className="text-2xl font-bold">工作台</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          欢迎回来，{user?.full_name || user?.email}
        </p>
      </div>
      <div className="relative overflow-hidden bg-teal-950 text-white rounded-2xl p-8">
        <Globe2
          className="absolute -right-10 -top-16 text-teal-300/15"
          size={310}
          strokeWidth={0.7}
        />
        <p className="text-teal-200 text-sm">
          TikTok Shop · {user?.is_superuser ? "全部店铺" : "我的店铺"}
        </p>
        <p className="my-5 text-4xl font-semibold">
          {shops.data?.count ?? "—"} <span className="text-base">家店铺</span>
        </p>
        <Link
          to="/shops"
          className="relative inline-flex items-center gap-3 text-sm bg-teal-200 text-teal-950 px-4 py-2 rounded-lg font-medium"
        >
          管理店铺
          <ArrowRight size={16} />
        </Link>
      </div>
      <div className="border rounded-xl p-6 bg-card">
        <h2 className="font-semibold mb-4">最近登记</h2>
        {shops.isError ? (
          <button type="button" onClick={() => shops.refetch()}>
            加载失败，点击重试
          </button>
        ) : shops.isPending ? (
          "正在加载…"
        ) : shops.data.data.length ? (
          shops.data.data.map((s) => (
            <Link
              key={s.id}
              to="/shops"
              className="flex items-center gap-3 py-4 border-t"
            >
              <Store size={18} />
              <span className="truncate">{s.name}</span>
              <span className="text-muted-foreground ml-auto">{s.market}</span>
            </Link>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            还没有店铺。进入店铺管理，登记店铺名称、市场和编号。
          </p>
        )}
      </div>
    </section>
  )
}

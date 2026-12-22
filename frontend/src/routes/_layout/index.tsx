import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Files,
  Globe2,
  Layers,
  Store,
} from "lucide-react"
import { Overview } from "@/components/Overview"
import { Button } from "@/components/ui/button"
import { useDirectoryContext } from "@/components/Workspace"
export const Route = createFileRoute("/_layout/")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "工作台 · TK-ERP" }] }),
})
const guides = [
  [
    "东南亚跨境店入驻",
    "准备营业执照、身份资料和店铺信息",
    "https://seller.tiktokshopglobalselling.com/account/register/sea?channel=newqd01",
  ],
  [
    "申请开发者身份",
    "了解卖家开发者和服务商的申请条件",
    "https://partner.tiktokshop.com/docv2/page/6789f73f18828103147a8ca1",
  ],
  [
    "了解官方测试店",
    "查看沙盒账号的创建和授权步骤",
    "https://partner.tiktokshop.com/docv2/page/64f199a2dc7f3e028d383538",
  ],
]
function Dashboard() {
  const { user, visible, select, result, current } = useDirectoryContext()
  const counts = new Map<string, number>()
  for (const shop of visible)
    counts.set(shop.market, (counts.get(shop.market) ?? 0) + 1)
  const markets = Array.from(counts).sort((a, b) => b[1] - a[1])
  const metrics = [
    {
      title: "店铺档案",
      number: visible.length,
      icon: Store,
      tint: "bg-teal-100 text-teal-800",
    },
    {
      title: "覆盖市场",
      number: counts.size,
      icon: Globe2,
      tint: "bg-indigo-100 text-indigo-700",
    },
    {
      title: "待授权店铺",
      number: visible.length,
      icon: Clock3,
      tint: "bg-amber-100 text-amber-800",
    },
  ]
  return (
    <section className="space-y-5">
      <div className="flex justify-between items-center gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">工作台</h1>
          <p className="text-muted-foreground text-sm mt-1 truncate">
            欢迎回来，{user?.full_name || user?.email}
          </p>
        </div>
        <Button asChild>
          <Link to="/shops">
            管理店铺 <ArrowRight />
          </Link>
        </Button>
      </div>
      {result.isError ? (
        <Button variant="outline" onClick={() => result.refetch()}>
          加载失败，重新加载
        </Button>
      ) : (
        <>
          <Overview />
          <div className="grid grid-cols-3 gap-2 sm:gap-5">
            {metrics.map((m) => (
              <div
                className="panel flex flex-col-reverse sm:flex-row items-start justify-between gap-2 p-3 sm:p-5"
                key={m.title}
              >
                <div>
                  <p className="text-muted-foreground text-xs sm:text-sm">
                    {m.title}
                  </p>
                  <p className="mt-2 text-2xl sm:text-3xl font-semibold tabular-nums">
                    {result.isPending ? "—" : m.number}
                  </p>
                </div>
                <span className={`rounded-xl p-2 sm:p-3 ${m.tint}`}>
                  <m.icon size={20} />
                </span>
              </div>
            ))}
          </div>
          {current && (
            <Button variant="outline" onClick={() => select("")}>
              清除店铺筛选
            </Button>
          )}
          <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
            <div className="panel overflow-hidden">
              <div className="flex justify-between items-center px-5 py-4 border-b">
                <h2 className="font-semibold">最近登记</h2>
                <Link
                  className="text-primary text-sm flex gap-1 items-center"
                  to="/shops"
                >
                  查看全部
                  <ArrowRight size={14} />
                </Link>
              </div>
              {result.isPending ? (
                <p className="p-5">正在加载…</p>
              ) : visible.length ? (
                <div className="px-5 divide-y">
                  {visible.slice(0, 5).map((s) => (
                    <Link
                      key={s.id}
                      to="/shops"
                      onClick={() => select(s.id)}
                      className="flex items-center gap-3 py-3 hover:text-teal-600"
                    >
                      <span className="rounded-lg bg-muted px-2 py-2 text-xs font-mono">
                        {s.market}
                      </span>
                      <span className="truncate text-sm font-medium">
                        {s.name}
                      </span>
                      <span className="ml-auto truncate max-w-36 text-muted-foreground text-xs">
                        {s.shop_code}
                      </span>
                      <ArrowUpRight size={15} />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="relative isolate flex flex-col items-center justify-center min-h-64 p-6 text-center overflow-hidden">
                  <div className="absolute -z-10 inset-0 opacity-50 [background-image:radial-gradient(#94a3b855_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(ellipse,black,transparent_72%)]" />
                  <div className="relative mb-5">
                    <Layers
                      className="absolute -left-8 top-3 -rotate-12 text-teal-600/50"
                      size={34}
                    />
                    <Files
                      className="absolute -right-8 top-3 rotate-12 text-indigo-400/50"
                      size={34}
                    />
                    <div className="relative bg-teal-100 rounded-2xl p-4 shadow-sm">
                      <Store className="text-teal-800" size={30} />
                    </div>
                  </div>
                  <h3 className="font-semibold">先从商品库开始</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    无需开店，先录入商品规格、采购成本和重量。
                  </p>
                  <Link
                    to="/products"
                    className="mt-4 text-sm text-primary font-medium hover:underline"
                  >
                    前往商品库 →
                  </Link>
                </div>
              )}
            </div>
            <div className="panel min-w-0">
              <h2 className="font-semibold px-5 py-4 border-b">
                {markets.length ? "市场分布" : "开店与接入指南"}
              </h2>
              {markets.length ? (
                <div className="max-h-80 overflow-auto p-5 space-y-5">
                  {markets.map(([code, n]) => (
                    <div key={code}>
                      <div className="flex justify-between mb-2 text-sm">
                        <span>{code}</span>
                        <span>
                          {n} 家 · {Math.round((n * 100) / visible.length)}%
                        </span>
                      </div>
                      <div className="h-2 rounded bg-muted">
                        <div
                          className="h-full bg-teal-500 rounded"
                          style={{ width: `${(n * 100) / visible.length}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="divide-y px-5">
                  {guides.map(([label, desc, url], i) => (
                    <a
                      key={label}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 py-5 group"
                    >
                      <span className="text-teal-700 dark:text-teal-300 text-sm font-mono">
                        0{i + 1}
                      </span>
                      <div>
                        <p className="font-medium text-sm group-hover:text-teal-600">
                          {label}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {desc}
                        </p>
                      </div>
                      <ArrowUpRight
                        size={16}
                        className="ml-auto shrink-0 text-muted-foreground"
                      />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        仅统计本地档案，尚未接入 TikTok Shop API。
        {markets.length > 0 && (
          <a
            href={guides[1][2]}
            className="underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            开发者申请指南
          </a>
        )}
      </p>
    </section>
  )
}

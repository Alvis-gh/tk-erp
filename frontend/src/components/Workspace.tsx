import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import {
  Check,
  ChevronRight,
  ChevronsUpDown,
  Search,
  Store,
  X,
} from "lucide-react"
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react"
import { type ShopPublic, ShopsService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import useAuth from "@/hooks/useAuth"

const pages = {
  "/": "工作台",
  "/shops": "店铺管理",
  "/fx": "汇率中心",
  "/studio": "运营中心",
  "/activity": "操作日志",
  "/orders": "销售订单",
  "/reports": "经营报表",
  "/products": "商品库",
  "/purchases": "采购管理",
  "/inventory": "库存管理",
  "/admin": "成员管理",
  "/settings": "账号设置",
} as const
type Path = keyof typeof pages
export function matches(shop: ShopPublic, keyword: string) {
  const query = keyword.trim().toLowerCase()
  return [shop.name, shop.market, shop.shop_code, shop.notes].some((value) =>
    value?.toLowerCase().includes(query),
  )
}
async function loadShops(signal: AbortSignal) {
  const shops = new Map<string, ShopPublic>()
  let skip = 0
  while (!signal.aborted) {
    const { data } = await ShopsService.readShops({
      query: { skip, limit: 100 },
      signal,
    })
    for (const shop of data.data) shops.set(shop.id, shop)
    skip += data.data.length
    if (!data.data.length || skip >= data.count) break
  }
  return [...shops.values()]
}
function useDirectory() {
  const { user } = useAuth()
  const result = useQuery({
    queryKey: ["shops", "directory", user?.id],
    enabled: !!user,
    queryFn: ({ signal }) => loadShops(signal),
    staleTime: 30000,
  })
  const key = `tk:scope:${user?.id}`
  const [id, setId] = useState(() => sessionStorage.getItem(key))
  const all = result.data ?? []
  const current = all.find((shop) => shop.id === id)
  const select = (value: string) => {
    setId(value)
    sessionStorage.setItem(key, value)
  }
  return {
    all,
    current,
    select,
    visible: current ? [current] : all,
    result,
    user,
  }
}
const Directory = createContext<ReturnType<typeof useDirectory> | null>(null)
export function useDirectoryContext() {
  const value = useContext(Directory)
  if (!value) throw new Error("缺少工作区")
  return value
}
export function Workspace({ children }: { children: ReactNode }) {
  const value = useDirectory()
  return <Directory.Provider value={value}>{children}</Directory.Provider>
}
export function WorkspaceTools() {
  const { user, current, all, select } = useDirectoryContext()
  const path = useRouterState({ select: (s) => s.location.pathname }) as Path
  const navigate = useNavigate()
  const [mode, setMode] = useState<"search" | "shop" | null>(null)
  const [query, setQuery] = useState("")
  function show(kind: "search" | "shop") {
    setQuery("")
    setMode(kind)
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault()
        setQuery("")
        setMode("search")
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  const filtered = all.filter((s) => matches(s, query))
  const links = (Object.keys(pages) as Path[]).filter(
    (k) =>
      mode === "search" &&
      (k !== "/admin" || user?.is_superuser) &&
      pages[k].includes(query.trim()),
  )
  function choose(id: string) {
    select(id)
    setMode(null)
    if ((path !== "/" && path !== "/shops") || mode === "search")
      navigate({ to: "/shops" })
  }
  return (
    <>
      <span className="hidden sm:flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/">工作区</Link>
        <ChevronRight size={14} />
        <span className="text-foreground">{pages[path]}</span>
      </span>
      <Button
        className="ml-auto text-muted-foreground"
        variant="ghost"
        aria-label="全局搜索"
        onClick={() => show("search")}
      >
        <Search />
        <span className="hidden lg:inline">搜索店铺或页面</span>
        <kbd className="hidden lg:inline text-xs rounded border px-1.5">
          ⌘ K
        </kbd>
      </Button>
      <Button
        variant="outline"
        onClick={() => show("shop")}
        aria-label="切换店铺"
      >
        <Store />
        <span className="truncate max-w-32">{current?.name || "全部店铺"}</span>
        <ChevronsUpDown />
      </Button>
      <Dialog
        open={!!mode}
        onOpenChange={(open) => {
          if (!open) setMode(null)
        }}
      >
        <DialogContent className="gap-3">
          <DialogTitle>{mode === "shop" ? "切换店铺" : "全局搜索"}</DialogTitle>
          <DialogDescription>
            仅显示你有权访问的店铺{mode === "search" ? "和页面" : ""}
          </DialogDescription>
          <Input
            aria-label="搜索内容"
            placeholder="输入店铺名称、编号或市场"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="max-h-[50vh] overflow-auto text-sm">
            {links.map((k) => (
              <Link
                key={k}
                className="flex p-3 justify-between hover:bg-muted rounded-md"
                to={k}
                onClick={() => setMode(null)}
              >
                {pages[k]}
                <ChevronRight size={16} />
              </Link>
            ))}
            {mode === "shop" && !query && (
              <button
                type="button"
                className="flex w-full justify-between p-3 hover:bg-muted rounded-md"
                onClick={() => choose("")}
              >
                全部店铺{!current && <Check size={16} />}
              </button>
            )}
            {filtered.map((shop) => (
              <button
                key={shop.id}
                type="button"
                onClick={() => choose(shop.id)}
                className="flex items-center gap-3 w-full p-3 hover:bg-muted rounded-md"
              >
                <Store size={16} />
                <span className="truncate">{shop.name}</span>
                <span className="ml-auto text-xs text-muted-foreground max-w-44 truncate">
                  {shop.market} · {shop.shop_code}
                </span>
                {current?.id === shop.id && <Check size={16} />}
              </button>
            ))}
            {!links.length && !filtered.length && (
              <p className="p-4 text-center text-muted-foreground">
                {query ? "未找到匹配项" : "还没有登记店铺"}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
export function PageTabs() {
  const path = useRouterState({ select: (s) => s.location.pathname }) as Path
  const navigate = useNavigate()
  const [tabs, setTabs] = useState<Path[]>(["/"])
  useEffect(() => {
    if (pages[path])
      setTabs((prev) => (prev.includes(path) ? prev : [...prev, path]))
  }, [path])
  return (
    <nav
      aria-label="已打开页面"
      className="flex border-b bg-card px-4 gap-4 overflow-auto"
    >
      {tabs.map((p, i) => (
        <div
          key={p}
          className={`flex shrink-0 items-center gap-2 text-sm border-b-2 ${p === path ? "border-primary text-primary font-medium" : "border-transparent text-muted-foreground"}`}
        >
          <Link className="py-2.5" to={p}>
            {pages[p]}
          </Link>
          {p !== "/" && (
            <button
              type="button"
              aria-label={`关闭${pages[p]}`}
              className="p-1 hover:bg-muted rounded"
              onClick={() => {
                setTabs((prev) => prev.filter((t) => t !== p))
                if (p === path) navigate({ to: tabs[i - 1] ?? "/" })
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      ))}
    </nav>
  )
}

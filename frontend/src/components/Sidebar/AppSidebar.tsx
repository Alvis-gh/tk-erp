import {
  ChartColumn,
  ClipboardList,
  Coins,
  History,
  LayoutDashboard,
  Package,
  Settings2,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  Warehouse,
} from "lucide-react"

import { SidebarAppearance } from "@/components/Common/Appearance"
import { Logo } from "@/components/Common/Logo"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import useAuth from "@/hooks/useAuth"
import { type Item, Main } from "./Main"
import { User } from "./User"

const baseItems: Item[] = [
  { icon: LayoutDashboard, title: "工作台", path: "/" },
  { icon: Store, title: "店铺管理", path: "/shops" },
  { icon: ShoppingBag, title: "销售订单", path: "/orders" },
  { icon: Sparkles, title: "运营中心", path: "/studio" },
  { icon: Package, title: "商品库", path: "/products" },
  { icon: ClipboardList, title: "采购管理", path: "/purchases" },
  { icon: Warehouse, title: "库存管理", path: "/inventory" },
  { icon: Coins, title: "汇率中心", path: "/fx" },
  { icon: ChartColumn, title: "经营报表", path: "/reports" },
]

export function AppSidebar() {
  const { user: currentUser } = useAuth()

  const items: Item[] = [
    { icon: History, title: "操作日志", path: "/activity" },
    { icon: Settings2, title: "账号设置", path: "/settings" },
  ]
  if (currentUser?.is_superuser)
    items.unshift({ icon: Users, title: "成员管理", path: "/admin" })
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-6 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:items-center">
        <Logo variant="responsive" />
      </SidebarHeader>
      <SidebarContent>
        <Main label="日常运营" items={baseItems} />
        <Main label="系统管理" items={items} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarAppearance />
        <User user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  )
}

export default AppSidebar

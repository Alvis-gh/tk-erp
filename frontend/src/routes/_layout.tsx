import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"

import { Footer } from "@/components/Common/Footer"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout")({
  component: Layout,
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({
        to: "/login",
      })
    }
  },
})

import { PageTabs, Workspace, WorkspaceTools } from "@/components/Workspace"

function Layout() {
  const { user, userError, reloadUser } = useAuth()
  if (!user)
    return (
      <main className="min-h-screen grid place-items-center text-sm">
        {userError ? (
          <button type="button" onClick={() => reloadUser()}>
            账号信息加载失败，点击重试
          </button>
        ) : (
          <p>正在加载工作区…</p>
        )}
      </main>
    )

  return (
    <Workspace key={user?.id}>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0 bg-slate-50 dark:bg-zinc-950">
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
            <SidebarTrigger className="-ml-1 text-muted-foreground" />
            <WorkspaceTools />
          </header>
          <PageTabs />
          <main className="flex-1 p-4 md:p-7">
            <div className="mx-auto max-w-7xl">
              {user?.read_only && (
                <p className="mb-4 rounded-lg border bg-muted px-4 py-2 text-sm">
                  只读模式 · 仅可查看本人业务数据，无法提交业务变更
                </p>
              )}
              <Outlet />
            </div>
          </main>
          <Footer />
        </SidebarInset>
      </SidebarProvider>
    </Workspace>
  )
}

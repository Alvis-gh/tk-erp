import { Appearance } from "@/components/Common/Appearance"
import { Logo } from "@/components/Common/Logo"
import { Footer } from "./Footer"

interface AuthLayoutProps {
  children: React.ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="bg-teal-950 bg-[radial-gradient(ellipse_at_bottom_left,#0f766e,transparent_70%)] text-white relative hidden lg:flex lg:items-center lg:justify-center">
        <div className="space-y-7">
          <Logo variant="full" className="text-4xl" asLink={false} />
          <p className="text-xl text-teal-100">TikTok Shop 店铺管理</p>
        </div>
      </div>
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-between lg:justify-end">
          <Logo className="lg:hidden" asLink={false} />
          <Appearance />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-xs">{children}</div>
        </div>
        <Footer />
      </div>
    </div>
  )
}

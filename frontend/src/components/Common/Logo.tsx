import { Link } from "@tanstack/react-router"
import { Layers } from "lucide-react"
import { cn } from "@/lib/utils"
export function Logo({
  variant = "full",
  className,
  asLink = true,
}: {
  variant?: "responsive" | "full" | "icon"
  className?: string
  asLink?: boolean
}) {
  const mark = (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 text-xl font-bold tracking-tight",
        className,
      )}
    >
      <Layers className="rounded-lg bg-teal-300 text-teal-950 p-1.5 size-8" />
      {variant !== "icon" && (
        <span className="group-data-[collapsible=icon]:hidden">TK-ERP</span>
      )}
    </span>
  )
  return asLink ? <Link to="/">{mark}</Link> : mark
}

import { ArrowDownUp, Columns3, Download, Search } from "lucide-react"
import { useState } from "react"
import type { ShopPublic } from "@/client"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { matches, useDirectoryContext } from "@/components/Workspace"

const columns = {
  market: "市场",
  shop_code: "店铺编号",
  status: "平台授权",
  notes: "备注",
  created_at: "登记日期",
}
type Column = keyof typeof columns
const keys = Object.keys(columns) as Column[]
function csvCell(text: string) {
  const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
function download(shops: ShopPublic[]) {
  const data = [
    ["店铺名称", "市场", "店铺编号", "备注"],
    ...shops.map((shop) => [
      shop.name,
      shop.market,
      shop.shop_code,
      shop.notes ?? "",
    ]),
  ]
  const csv = data.map((row) => row.map(csvCell).join(",")).join("\r\n")
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  )
  const link = document.createElement("a")
  link.href = url
  link.download = "店铺档案.csv"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function ShopTable({
  edit,
  remove,
  busy,
}: {
  edit: (shop: ShopPublic) => void
  remove: (shop: ShopPublic) => void
  busy: boolean
}) {
  const { visible, user, current, select } = useDirectoryContext()
  const [query, setQuery] = useState("")
  const [market, setMarket] = useState("")
  const [sort, setSort] = useState("latest")
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(15)
  const [checked, setChecked] = useState<string[]>([])
  const key = `tk:columns:${user?.id}`
  const [hidden, setHidden] = useState(() =>
    keys.filter((k) => localStorage.getItem(key)?.split(",").includes(k)),
  )
  const shown = keys.filter((k) => !hidden.includes(k))
  const markets = Array.from(new Set(visible.map((s) => s.market))).sort()
  const filtered = visible.filter(
    (s) => (!market || s.market === market) && matches(s, query),
  )
  if (sort === "name")
    filtered.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))
  if (sort === "oldest") filtered.reverse()
  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const index = Math.min(page, pages - 1)
  const rows = filtered.slice(index * size, (index + 1) * size)
  const selected = filtered.filter((s) => checked.includes(s.id))
  function reset() {
    setPage(0)
    setChecked([])
  }
  function toggle(ids: string[], on: boolean) {
    setChecked((prev) =>
      on
        ? Array.from(new Set([...prev, ...ids]))
        : prev.filter((id) => !ids.includes(id)),
    )
  }
  const control = "rounded-md border bg-background px-3 text-sm h-9"
  return (
    <div className="panel min-w-0">
      <div className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search
            size={16}
            className="absolute top-2.5 left-3 text-muted-foreground"
          />
          <Input
            aria-label="筛选店铺"
            className="pl-9"
            type="search"
            placeholder="名称、编号或备注"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              reset()
            }}
          />
        </div>
        <select
          aria-label="市场筛选"
          className={control}
          value={market}
          onChange={(e) => {
            setMarket(e.target.value)
            reset()
          }}
        >
          <option value="">全部市场</option>
          {markets.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <div className="relative">
          <ArrowDownUp
            size={14}
            className="absolute left-3 top-3 pointer-events-none"
          />
          <select
            aria-label="排序"
            className={`${control} pl-8`}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              setPage(0)
            }}
          >
            <option value="latest">最新登记</option>
            <option value="oldest">最早登记</option>
            <option value="name">店铺名称</option>
          </select>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" aria-label="显示列">
              <Columns3 />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {keys.map((k) => (
              <DropdownMenuCheckboxItem
                key={k}
                checked={!hidden.includes(k)}
                onCheckedChange={(on) => {
                  const next = on
                    ? hidden.filter((h) => h !== k)
                    : [...hidden, k]
                  setHidden(next)
                  localStorage.setItem(key, next.join(","))
                }}
              >
                {columns[k]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          disabled={!filtered.length}
          onClick={() => download(selected.length ? selected : filtered)}
        >
          <Download />
          {selected.length ? `导出已选 (${selected.length})` : "导出筛选结果"}
        </Button>
      </div>
      {Boolean(current || query || market || selected.length) && (
        <div className="px-4 pb-3 flex flex-wrap gap-3 items-center text-sm">
          <span>
            {current?.name || "全部店铺"} · 匹配 {filtered.length} 家
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              reset()
              setQuery("")
              setMarket("")
              select("")
            }}
          >
            清除筛选和选择
          </Button>
        </div>
      )}
      <div className="overflow-auto">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-muted/70 border-y text-muted-foreground">
            <tr>
              <th className="pl-4">
                <input
                  type="checkbox"
                  aria-label="选择本页"
                  disabled={!rows.length}
                  checked={
                    !!rows.length && rows.every((s) => checked.includes(s.id))
                  }
                  onChange={(e) =>
                    toggle(
                      rows.map((s) => s.id),
                      e.target.checked,
                    )
                  }
                />
              </th>
              {["店铺名称", ...shown.map((k) => columns[k]), "操作"].map(
                (label) => (
                  <th className="p-3 font-medium" key={label}>
                    {label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-b hover:bg-muted/40 has-checked:bg-teal-500/5"
              >
                <td className="pl-4">
                  <input
                    type="checkbox"
                    aria-label={`选择 ${row.name}`}
                    checked={checked.includes(row.id)}
                    onChange={(e) => toggle([row.id], e.target.checked)}
                  />
                </td>
                <td
                  className="p-3 max-w-64 truncate font-medium"
                  title={row.name}
                >
                  {row.name}
                </td>
                {shown.map((k) => (
                  <td
                    key={k}
                    className="p-3 max-w-52 truncate"
                    title={k === "notes" ? (row.notes ?? "") : undefined}
                  >
                    {k === "status" ? (
                      <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-1 text-xs">
                        未授权
                      </span>
                    ) : k === "created_at" ? (
                      row.created_at ? (
                        new Date(row.created_at).toLocaleDateString("zh-CN")
                      ) : (
                        "—"
                      )
                    ) : (
                      row[k] || "—"
                    )}
                  </td>
                ))}
                <td className="pr-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => edit(row)}
                  >
                    编辑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    disabled={busy}
                    onClick={() => remove(row)}
                  >
                    删除
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p className="text-center text-sm p-12 text-muted-foreground">
          {visible.length
            ? "没有符合条件的店铺，请调整筛选条件。"
            : "还没有店铺档案，点击「新增店铺」开始登记。"}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 p-4 text-sm text-muted-foreground">
        <span className="mr-auto">共 {filtered.length} 家</span>
        <select
          aria-label="每页行数"
          className={control}
          value={size}
          onChange={(e) => {
            setSize(Number(e.target.value))
            setPage(0)
          }}
        >
          {[15, 30, 50].map((n) => (
            <option key={n} value={n}>
              {n} 条 / 页
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="outline"
          disabled={!index}
          onClick={() => setPage(index - 1)}
        >
          上一页
        </Button>
        {index + 1} / {pages}
        <Button
          size="sm"
          variant="outline"
          disabled={index + 1 >= pages}
          onClick={() => setPage(index + 1)}
        >
          下一页
        </Button>
      </div>
    </div>
  )
}

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import { InventoryService, type StockRow } from "@/client"
import { amount, download } from "@/components/Orders/Editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { handleError } from "@/utils"

const location = (r: StockRow) =>
  [r.zone, r.rack, r.bin_code].filter(Boolean).join(" / ")
const labelId = (r: StockRow) =>
  r.id.replace(/-/g, "").slice(0, 16).toUpperCase()

// Code 39, hexadecimal subset. Each bit selects a wide or narrow bar/space.
const widths = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, 0x109,
  0x049, 0x148, 0x019, 0x118, 0x058,
]
function Barcode({ row }: { row: StockRow }) {
  const value = labelId(row)
  const symbols = [
    0x094,
    ...Array.from(value, (ch) => widths[Number.parseInt(ch, 16)]),
    0x094,
  ]
  let x = 12
  const bars: string[] = []
  for (const pattern of symbols) {
    for (let i = 8; i >= 0; i--) {
      const w = pattern & (1 << i) ? 3 : 1
      if (i % 2 === 0) bars.push(`M${x} 0h${w}v42h-${w}Z`)
      x += w
    }
    x++
  }
  return (
    <div className="bg-white text-black text-center p-2 break-inside-avoid break-all">
      <div>
        {row.name} · {row.spec} · {row.code}
      </div>
      <svg
        role="img"
        aria-label={`Code 39 ${value}`}
        viewBox={`0 0 ${x + 12} 42`}
        className="w-full my-1"
      >
        <title>{value}</title>
        <path d={bars.join("")} fill="black" />
      </svg>
      <div className="font-mono">{value}</div>
    </div>
  )
}

export function Location({
  row,
  site,
  locked,
}: {
  row: StockRow
  site: string
  locked: boolean
}) {
  const cache = useQueryClient()
  const [zone, setZone] = useState(row.zone ?? "")
  const [rack, setRack] = useState(row.rack ?? "")
  const [bin, setBin] = useState(row.bin_code ?? "")
  const save = useMutation({
    mutationFn: () =>
      InventoryService.setLocation({
        path: { warehouse_id: site, variant_id: row.id },
        body: { zone, rack, bin_code: bin },
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["inventory"] })
      toast.success("已保存拣货位")
    },
    onError: (e) => handleError.call(toast.error, e),
  })
  return (
    <details className="text-xs mt-2">
      <summary className="cursor-pointer text-teal-700">
        拣货位 · {location(row) || "未设置"}
      </summary>
      <div className="grid grid-cols-3 my-2 gap-1">
        <Input
          disabled={locked}
          placeholder="分区"
          aria-label="分区"
          maxLength={32}
          value={zone}
          onChange={(e) => setZone(e.target.value)}
        />
        <Input
          disabled={locked}
          placeholder="货架"
          aria-label="货架"
          maxLength={32}
          value={rack}
          onChange={(e) => setRack(e.target.value)}
        />
        <Input
          disabled={locked}
          placeholder="库位"
          aria-label="库位"
          maxLength={32}
          value={bin}
          onChange={(e) => setBin(e.target.value)}
        />
      </div>
      <Button
        size="sm"
        disabled={locked || save.isPending}
        onClick={() => save.mutate()}
      >
        保存拣货位
      </Button>
    </details>
  )
}

export function WarehouseTools({
  rows,
  filtered,
  locked,
  scan,
  warehouse,
}: {
  rows: StockRow[]
  filtered: StockRow[]
  locked: boolean
  scan: (row: StockRow, kind: "in" | "out") => void
  warehouse: string
}) {
  const [days, set] = useState("14")
  const [kind, choose] = useState<"in" | "out">("in")
  const [text, write] = useState("")
  const [open, toggle] = useState(false)
  const [print, prepare] = useState(false)
  const [lead, setLead] = useState("0"),
    [pack, setPack] = useState("1")
  const valid =
    lead !== "" &&
    Number.isInteger(+lead) &&
    +lead >= 0 &&
    +lead <= 180 &&
    Number.isInteger(+pack) &&
    +pack >= 1 &&
    +pack <= 10000 &&
    Number.isInteger(+days) &&
    +days > 0 &&
    +days <= 365
  const demand =
    open && valid
      ? filtered
          .filter((r) => r.sold_30d)
          .map((r) => {
            const sold = r.sold_30d ?? 0
            const qty = Math.max(
              0,
              Math.ceil((sold * (+days + +lead)) / 30) +
                r.minimum -
                r.available -
                (r.incoming ?? 0),
            )
            const rounded = Math.ceil(qty / +pack) * +pack
            return {
              r,
              qty: rounded,
              cost: rounded * r.cost_cents,
              sold,
              coverage: (30 * r.available) / sold,
            }
          })
          .sort((a, b) => a.coverage - b.coverage)
      : []
  const planned = demand.filter((x) => x.qty > 0)
  function exportPlan() {
    const lines = [
      "SKU,可用,本仓在途,交期天数,覆盖天数,箱规,采购件数,预算元",
      ...planned.map(({ r, qty, cost }) =>
        [
          `"'${r.code.replace(/"/g, '""')}"`,
          r.available,
          r.incoming ?? 0,
          +lead,
          +days,
          +pack,
          qty,
          amount(cost),
        ].join(","),
      ),
    ]
    download(
      new Blob([`\uFEFF${lines.join("\r\n")}`], {
        type: "text/csv;charset=utf-8",
      }),
      "采购建议.csv",
    )
  }
  const labels = filtered.slice(0, 30)
  const cards = print
    ? labels.map((row) => (
        <div
          key={row.id}
          className="border bg-white text-black text-center p-2"
        >
          {warehouse} · {location(row)}
          <Barcode row={row} />
        </div>
      ))
    : null
  return (
    <details
      onToggle={(e) => toggle(e.currentTarget.open)}
      className="panel p-4 text-sm"
    >
      <summary className="cursor-pointer font-medium">
        仓库作业 · 扫码、标签与销量预测
      </summary>
      {open && (
        <div className="space-y-3 mt-3">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const code = text.trim().toUpperCase()
              const found = rows.filter(
                (r) => labelId(r) === code || r.code.toUpperCase() === code,
              )
              if (found.length !== 1)
                return toast.error(
                  found.length
                    ? "编码重复，请手动选择"
                    : "当前仓库未找到该编码",
                )
              if (kind === "out" && found[0].available <= 0)
                return toast.error("当前没有可用库存")
              scan(found[0], kind)
              write("")
            }}
          >
            <select
              aria-label="扫码操作"
              value={kind}
              className="border rounded bg-background"
              onChange={(e) => choose(e.target.value === "in" ? "in" : "out")}
            >
              <option value="in">扫码入库</option>
              <option value="out">扫码出库</option>
            </select>
            <Input
              className="max-w-64"
              aria-label="扫描编码"
              placeholder="扫描内部条码或输入完整 SKU"
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            <Button type="submit" disabled={locked || !text.trim()}>
              核对数量
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!labels.length}
              onClick={() => prepare(!print)}
            >
              {print ? "收起标签" : "预览标签"}（{labels.length}）
            </Button>
          </form>
          {print && (
            <>
              <p>
                当前筛选的前 30 项，每项一张 Code 39
                内部标签。请先试打并核对扫码结果。
              </p>
              <Button onClick={() => window.print()}>打印标签</Button>
              <div className="grid md:grid-cols-3 gap-2 text-xs">{cards}</div>
              {createPortal(
                <div className="tk-labels hidden text-xs">
                  <style>
                    {
                      "@media print {body > :not(.tk-labels){display:none!important}.tk-labels{display:block!important}.tk-labels > div{width:90mm;break-inside:avoid;}}"
                    }
                  </style>
                  {cards}
                </div>,
                document.body,
              )}
            </>
          )}
          <div className="flex gap-2 items-center">
            <label htmlFor="days-cover">计划覆盖天数</label>
            <Input
              className="w-24"
              id="days-cover"
              type="number"
              min="1"
              max="365"
              value={days}
              onChange={(e) => set(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <label htmlFor="WarehouseTools0">
              采购交期（天）
              <Input
                id="WarehouseTools0"
                type="number"
                min="0"
                max="180"
                value={lead}
                onChange={(e) => setLead(e.target.value)}
              />
            </label>
            <label htmlFor="WarehouseTools1">
              每箱件数
              <Input
                id="WarehouseTools1"
                type="number"
                min="1"
                max="10000"
                value={pack}
                onChange={(e) => setPack(e.target.value)}
              />
            </label>
            <Button
              variant="outline"
              disabled={!planned.length}
              onClick={exportPlan}
            >
              导出采购建议
            </Button>
          </div>
          <p>
            建议采购 {planned.length} 个 SKU ·{" "}
            {planned.reduce((n, x) => n + x.qty, 0)} 件 · 预计 ¥
            {amount(planned.reduce((n, x) => n + x.cost, 0))}
          </p>
          <p className="text-xs text-muted-foreground">
            近 30
            天本仓发货件数排除模拟和已退货订单。按日均销量估算可售天数。建议采购量为覆盖期与交期销量向上取整加安全库存，减可用量及本仓在途，再向上取整到整箱。风险提示仅比较可用库存和交期。仅供参考。
          </p>
          <div className="max-h-64 overflow-auto">
            {demand.map(({ r, qty, sold, coverage }) => (
              <div
                className="border-b py-2 grid gap-1 sm:grid-cols-4"
                key={r.id}
              >
                <strong>{r.code}</strong>
                <span>日均 {(sold / 30).toFixed(2)} 件</span>
                <span>
                  可售 {coverage.toFixed(1)} 天{" "}
                  {coverage < +lead && (
                    <strong className="text-amber-700">交期内可能断货</strong>
                  )}
                </span>
                <span>
                  建议采购 {qty} 件 · ¥{amount(qty * r.cost_cents)}
                </span>
              </div>
            ))}
            {!demand.length && (
              <p>
                {valid
                  ? "筛选结果中暂无近 30 天发货记录"
                  : "覆盖 1–365 天、交期 0–180 天、每箱 1–10000 件，请填写整数"}
              </p>
            )}
          </div>
        </div>
      )}
    </details>
  )
}

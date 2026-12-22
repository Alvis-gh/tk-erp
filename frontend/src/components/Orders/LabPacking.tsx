import { useState } from "react"
import { createPortal } from "react-dom"
import type { LabCommand, LabOrder } from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function LabPacking({
  orders,
  send,
  disabled,
}: {
  orders: LabOrder[]
  send: (v: LabCommand) => void
  disabled: boolean
}) {
  const [numbers, change] = useState<Record<string, string>>({})
  const [provider, select] = useState<LabCommand["provider"]>("1001")
  const [checked, check] = useState<string[]>([])
  const parcels = new Map<string, LabOrder[]>()
  for (const row of orders) {
    if (row.state === "cancelled") continue
    const items = parcels.get(row.package_id) ?? []
    items.push(row)
    parcels.set(row.package_id, items)
  }
  const ready = [...parcels].filter(([, items]) =>
    items.every((x) => x.state === "ready"),
  )
  if (!ready.length) return null
  const selected = ready.filter(([id]) => numbers[id]?.trim())
  const picks = new Map<string, number>()
  for (const [, items] of selected)
    for (const item of items)
      picks.set(item.sku, (picks.get(item.sku) ?? 0) + item.quantity)
  const packages = selected.map(([package_id]) => ({
    package_id,
    tracking: numbers[package_id].trim().toUpperCase(),
  }))
  const valid =
    packages.length > 0 &&
    packages.every(
      ({ tracking }) =>
        /^[A-Z0-9-]{1,48}$/.test(tracking) &&
        tracking.replace(/-/g, "") &&
        !orders.some((o) => o.tracking === tracking),
    ) &&
    new Set(packages.map((p) => p.tracking)).size === packages.length
  const carrier = provider === "1001" ? "演练快递 A" : "演练快递 B"
  const summary = [...picks].map(([sku, n]) => `${sku} × ${n}`).join(" · ")
  return (
    <details className="border rounded-lg p-3">
      <summary className="cursor-pointer font-medium">
        拣货与批量发货 · {ready.length} 个就绪包裹
      </summary>
      <fieldset disabled={disabled} className="mt-3 space-y-2">
        <p>填写运单号选中包裹，按拣货单复核后一起发货。面单仅供演练。</p>
        <select
          aria-label="批次物流商"
          value={provider}
          onChange={(e) => select(e.target.value as LabCommand["provider"])}
        >
          <option value="1001">演练快递 A</option>
          <option value="1002">演练快递 B</option>
        </select>
        {ready.map(([id, items]) => (
          <div
            key={id}
            className="flex gap-2 items-center flex-wrap border-b py-2"
          >
            <span className="flex-1 min-w-48">
              {items
                .map((x) => `#${x.id} ${x.sku} × ${x.quantity}`)
                .join(" / ")}
            </span>
            <Input
              className="sm:w-44"
              aria-label={`包裹运单 ${id}`}
              placeholder="虚构运单号"
              maxLength={48}
              value={numbers[id] ?? ""}
              onChange={(e) => {
                change({ ...numbers, [id]: e.target.value })
                check(checked.filter((x) => x !== id))
              }}
            />
            <label>
              <input
                type="checkbox"
                disabled={!numbers[id]?.trim()}
                checked={checked.includes(id)}
                onChange={(e) =>
                  check(
                    e.target.checked
                      ? [...checked, id]
                      : checked.filter((x) => x !== id),
                  )
                }
              />{" "}
              已核对
            </label>
          </div>
        ))}
        <p>拣货汇总 · {summary || "尚未选择"}</p>
        {!valid && packages.length > 0 && <p role="alert">运单号无效或重复</p>}
        <Button
          variant="outline"
          disabled={!valid}
          onClick={() => window.print()}
        >
          打印拣货单与模拟面单
        </Button>{" "}
        <Button
          disabled={!valid || !selected.every(([id]) => checked.includes(id))}
          onClick={() => send({ action: "batch", packages, provider })}
        >
          确认批量发货（{packages.length}）
        </Button>
      </fieldset>
      {valid &&
        createPortal(
          <div className="tk-pack hidden">
            <style>
              {
                "@media print {body > :not(.tk-pack){display:none!important}.tk-pack{display:block!important;color:black;background:white}.tk-pack article{break-before:page}}"
              }
            </style>
            <h1>模拟拣货单 · {carrier}</h1>
            <p>{summary}</p>
            {selected.map(([id, items]) => (
              <article key={id}>
                <h2>模拟面单 · 禁止交寄</h2>
                <p>
                  {carrier} · {numbers[id].trim().toUpperCase()}
                </p>
                <p>
                  包裹 {id} · 模拟收件人 {items[0].buyer}
                </p>
                {items.map((x) => (
                  <p key={x.id}>
                    #{x.id} · {x.sku} × {x.quantity}
                  </p>
                ))}
              </article>
            ))}
          </div>,
          document.body,
        )}
    </details>
  )
}

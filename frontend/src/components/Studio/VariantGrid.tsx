import { Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import type { DraftVariant } from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Photo } from "./photos"
import { Presets } from "./Resources"

export const blank = () => ({ code: "", spec: "", cost: "", weight: "" })
function parts(s: string) {
  return Array.from(
    new Set(
      s
        .split(/[,，、\n]/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  )
}
export function VariantGrid({
  rows,
  photos,
  write,
}: {
  photos: Photo[]
  rows: DraftVariant[]
  write: (rows: DraftVariant[]) => void
}) {
  const [prefix, setPrefix] = useState("")
  const [colors, setColors] = useState("")
  const [sizes, setSizes] = useState("")
  const [cost, setCost] = useState("")
  const [weight, setWeight] = useState("")
  const first = parts(colors),
    second = parts(sizes)
  const count = Math.max(1, first.length) * Math.max(1, second.length)
  const apply = (row: DraftVariant) => ({
    ...row,
    cost: cost || row.cost,
    weight: weight || row.weight,
  })
  function generate() {
    const base = prefix.trim().toUpperCase()
    if (!base || (!first.length && !second.length))
      return toast.error("请填写编码前缀和至少一组规格")
    if (count > 100) return toast.error("每款商品最多 100 个 SKU")
    const next = rows.filter(
      (row) => row.code.trim() || row.spec.trim() || row.weight || row.cost,
    )
    const codes = new Set(next.map((row) => row.code.trim().toUpperCase()))
    const specs = new Set(next.map((row) => row.spec.trim()))
    let serial = 1,
      added = 0
    for (const left of first.length ? first : [""]) {
      for (const right of second.length ? second : [""]) {
        const spec = [left, right].filter(Boolean).join(" / ")
        if (spec.length > 100) return toast.error("组合规格超过 100 字")
        if (specs.has(spec)) continue
        let code: string
        do {
          code = `${base}-${String(serial++).padStart(3, "0")}`
        } while (codes.has(code))
        if (code.length > 64) return toast.error("生成的编码超过 64 字")
        specs.add(spec)
        next.push(apply({ ...blank(), spec, code }))
        added++
      }
    }
    if (next.length > 100)
      return toast.error("合并后超过 100 个 SKU，请减少组合")
    if (!added) return toast.info("这些规格已存在")
    write(next)
    toast.success(`新增 ${added} 个 SKU`)
  }
  return (
    <div className="space-y-3">
      <details className="rounded-lg bg-muted/50 p-3 text-sm">
        <summary className="cursor-pointer text-teal-700 dark:text-teal-300 font-medium">
          批量生成 SKU · 批量填充成本和重量
        </summary>
        <Presets
          kind="matrix"
          values={{ colors, sizes }}
          apply={(d) => {
            setColors(d.colors || "")
            setSizes(d.sizes || "")
          }}
        />
        <div className="grid gap-2 mt-3 sm:grid-cols-3">
          <label htmlFor="matrix-prefix">
            编码前缀
            <Input
              id="matrix-prefix"
              maxLength={60}
              placeholder="CUP"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
          </label>
          <label htmlFor="matrix-colors">
            颜色 / 款式
            <Input
              id="matrix-colors"
              maxLength={600}
              placeholder="蓝色，白色"
              value={colors}
              onChange={(e) => setColors(e.target.value)}
            />
          </label>
          <label htmlFor="matrix-sizes">
            尺寸 / 容量
            <Input
              id="matrix-sizes"
              maxLength={600}
              placeholder="350ml，500ml"
              value={sizes}
              onChange={(e) => setSizes(e.target.value)}
            />
          </label>
          <label htmlFor="matrix-cost">
            统一成本 · 元
            <Input
              id="matrix-cost"
              type="number"
              min={0}
              step=".01"
              max={9999999.99}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </label>
          <label htmlFor="matrix-weight">
            统一重量 · 克
            <Input
              id="matrix-weight"
              type="number"
              min={0}
              max={10000000}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </label>
        </div>
        <p className="my-3 text-xs text-muted-foreground">
          每组用逗号分隔，生成时跳过已有规格，保留已填编码。统一填充只修改非空字段。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={generate}>
            生成组合（{first.length + second.length ? count : 0}）
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!cost && !weight}
            onClick={() => {
              if (confirm("将已填写的统一成本或重量应用到全部规格？"))
                write(rows.map(apply))
            }}
          >
            填充全部规格
          </Button>
        </div>
      </details>
      {rows.map((row, i) => (
        <div
          key={`variant-${i}`}
          className="grid grid-cols-2 sm:grid-cols-[1.5fr_1.5fr_1fr_1fr_auto] items-end gap-2 text-xs border-b pb-3"
        >
          {(["code", "spec", "cost", "weight"] as const).map((k) => (
            <label key={k} htmlFor={`${k}-${i}`}>
              {
                {
                  code: "SKU 编码",
                  spec: "规格",
                  cost: "成本（元）",
                  weight: "重量（克）",
                }[k]
              }
              <Input
                required
                id={`${k}-${i}`}
                value={row[k]}
                onChange={(e) =>
                  write(
                    rows.map((r, j) =>
                      j === i ? { ...r, [k]: e.target.value } : r,
                    ),
                  )
                }
                {...(k === "spec" || k === "code"
                  ? {
                      maxLength: k === "spec" ? 100 : 64,
                      placeholder: k === "spec" ? "蓝色 / 500ml" : "CUP-001",
                    }
                  : {
                      type: "number",
                      min: 0,
                      max: k === "cost" ? 9999999.99 : 10000000,
                      step: k === "cost" ? ".01" : "1",
                      placeholder: "0",
                    })}
              />
            </label>
          ))}
          {photos.length > 0 && (
            <label className="flex gap-2 items-center sm:row-start-2 sm:col-span-3">
              <select
                aria-label={`规格图 ${i + 1}`}
                value={row.image_ref ?? ""}
                className="rounded border px-2 h-8 bg-background"
                onChange={(e) =>
                  write(
                    rows.map((r, j) =>
                      j === i ? { ...r, image_ref: e.target.value } : r,
                    ),
                  )
                }
              >
                <option value="">沿用主图</option>
                {photos.map((img, n) => (
                  <option key={img.ref} value={img.ref}>
                    图库第 {n + 1} 张
                  </option>
                ))}
              </select>
              <img
                alt="规格图预览"
                className="size-10 rounded object-contain"
                src={`data:image/jpeg;base64,${(photos.find((p) => p.ref === row.image_ref) ?? photos[0]).data}`}
              />
            </label>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={rows.length === 1}
            aria-label="移除规格"
            onClick={() => write(rows.filter((_, j) => j !== i))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={rows.length >= 100}
        onClick={() => write([...rows, blank()])}
      >
        <Plus />
        添加规格
      </Button>
    </div>
  )
}

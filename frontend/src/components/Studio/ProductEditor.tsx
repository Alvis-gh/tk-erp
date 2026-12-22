import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import {
  type DraftVariant,
  type DraftWrite,
  type ProductCreate,
  type ProductPublic,
  ProductsService,
  StudioService,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { handleError } from "@/utils"
import { Gallery, useCover } from "./CatalogTools"
import { ListingAssistant } from "./ListingAssistant"
import { type Fields, Pricing } from "./Pricing"
import { Details, Pictures, Preview } from "./ProductDetails"
import { remap } from "./photos"
import { Assets, Profile } from "./Resources"
import { blank, VariantGrid } from "./VariantGrid"

const fees = {
  shipping: "物流（元）",
  pack: "包材（元）",
  platform: "平台费（%）",
  commission: "达人佣金（%）",
  adRate: "广告（%）",
  margin: "目标利润率（%）",
  discount: "折扣（减 %）",
}
function Estimate({ rows }: { rows: DraftVariant[] }) {
  const [index, pick] = useState(0)
  const [inputs, setInputs] = useState<Fields>({ margin: "20" })
  const active = Math.min(index, rows.length - 1)
  function patch(k: string, v: string) {
    setInputs((prev) => ({ ...prev, [k]: v }))
  }
  return (
    <details className="panel p-4 text-sm">
      <summary className="font-semibold cursor-pointer">
        04　六国定价与利润试算
      </summary>
      <p className="text-xs text-muted-foreground my-3">
        费用均按单件计算，留空按零计。试算值不写入商品，长期模板请在运营中心维护。
      </p>
      <label>
        试算 SKU
        <select
          className="ml-2 max-w-full h-9 border rounded-md bg-background"
          value={active}
          onChange={(e) => pick(Number(e.target.value))}
        >
          {rows.map((v, i) => (
            <option value={i} key={`sku-${i}`}>
              {v.code || `规格 ${i + 1}`} · ¥{v.cost || "0"}
            </option>
          ))}
        </select>
      </label>
      <div className="my-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {Object.entries(fees).map(([k, label]) => (
          <label key={k} htmlFor={`estimate-${k}`}>
            {label}
            <Input
              id={`estimate-${k}`}
              type="number"
              min="0"
              step=".01"
              max={k === "shipping" || k === "pack" ? 9999999 : 99.99}
              value={inputs[k] ?? ""}
              onChange={(e) => patch(k, e.target.value)}
            />
          </label>
        ))}
      </div>
      <Pricing
        compare
        key={active}
        data={{ ...inputs, cost: rows[active].cost }}
        patch={patch}
      />
    </details>
  )
}

export function ProductEditor({
  product,
  draft,
  pending,
  save,
  close,
}: {
  product: ProductPublic | null
  draft?: DraftWrite
  pending: boolean
  save: (body: ProductCreate) => void
  close: () => void
}) {
  const cache = useQueryClient()
  const [form, setForm] = useState<DraftWrite>(
    () =>
      draft ?? {
        name: product?.name ?? "",
        brand: product?.brand,
        tags: product?.tags,
        attributes: product?.attributes,
        category: product?.category ?? "",
        description: product?.description ?? "",
        images: [],
        variants: product?.variants.map((v) => ({
          image_ref: v.image_ref,
          code: v.code,
          spec: v.spec,
          cost: (v.cost_cents / 100).toFixed(2),
          weight: String(v.weight_g),
        })) ?? [blank()],
      },
  )
  const gallery = useQuery({
    queryKey: ["gallery", product?.id],
    enabled: !!product,
    queryFn: async () =>
      (await StudioService.gallery({ path: { id: product?.id ?? "" } })).data,
  })
  const photos = product
    ? (gallery.data ?? []).map((img) => ({ ref: img.id ?? "", data: img.data }))
    : form.images.map((data, i) => ({ ref: `new-${i}`, data }))
  const cover = useCover(product?.cover_id)
  const photo = product ? cover.data : form.images[0]
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  function patch(change: Partial<DraftWrite>) {
    setDirty(true)
    setForm((prev) => ({ ...prev, ...change }))
  }
  const store = useMutation({
    mutationFn: () => ProductsService.saveDraft({ body: form }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["product-drafts"] })
      toast.success("已保存到草稿箱")
      close()
    },
    onError: handleError.bind(toast.error),
  })
  const locked = busy || pending || store.isPending
  function dismiss() {
    if (!locked && (!dirty || confirm("放弃尚未保存的商品修改？"))) close()
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (locked) return
    const variants = form.variants.map((v) => ({
      image_ref: v.image_ref ?? "",
      code: v.code.trim().toUpperCase(),
      spec: v.spec.trim(),
      cost_cents: Math.round(Number(v.cost) * 100),
      weight_g: Number(v.weight),
    }))
    if (!form.name.trim() || variants.some((v) => !v.code || !v.spec))
      return toast.error("名称、编码和规格不能为空")
    if (new Set(variants.map((v) => v.code)).size !== variants.length)
      return toast.error("SKU 编码不能重复")
    save({
      name: form.name.trim(),
      brand: form.brand,
      tags: form.tags,
      attributes: form.attributes,
      category: form.category.trim(),
      description: form.description,
      variants,
      ...(!product ? { images: form.images, draft: form.draft } : {}),
    })
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) dismiss()
      }}
    >
      <DialogContent
        className="sm:max-w-6xl max-w-full h-[96dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 overflow-hidden"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="px-5 py-4 border-b">
          <DialogTitle>
            {product ? "编辑商品" : draft ? "编辑草稿" : "新增商品"}
          </DialogTitle>
          <DialogDescription className="pt-1">
            本地商品库 · 每个规格使用独立 SKU 编码，保存后不会向平台发布。
          </DialogDescription>
        </div>
        <div className="overflow-y-auto bg-muted/40 p-3 sm:p-5">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px] items-start">
            <div className="min-w-0 space-y-4">
              <form id="catalog-editor" onSubmit={submit}>
                <fieldset
                  disabled={pending || store.isPending}
                  className="space-y-4 min-w-0"
                >
                  <section className="panel p-4 space-y-4 text-sm">
                    <h3 className="font-semibold">01　基本信息</h3>
                    <div className="grid sm:grid-cols-[2fr_1fr] gap-3">
                      <label htmlFor="product-name">
                        商品名称
                        <Input
                          id="product-name"
                          required
                          maxLength={150}
                          placeholder="例如 轻量运动水杯"
                          value={form.name}
                          onChange={(e) => patch({ name: e.target.value })}
                        />
                      </label>
                      <label htmlFor="product-category">
                        分类（选填）
                        <Input
                          id="product-category"
                          maxLength={80}
                          placeholder="例如 户外用品"
                          value={form.category}
                          onChange={(e) => patch({ category: e.target.value })}
                        />
                      </label>
                    </div>
                    <Profile form={form} patch={patch} />
                    {!product && (
                      <Assets
                        disabled={busy || form.images.length >= 8}
                        pick={(image) =>
                          patch({ images: [...form.images, image] })
                        }
                      />
                    )}
                    <div className="flex items-center gap-2">
                      <h4>商品图片</h4>
                      <span className="text-muted-foreground text-xs">
                        {product
                          ? "点击图库管理图片，修改即时生效"
                          : "最多 8 张，拖动排序，首张为主图"}
                      </span>
                    </div>
                    {product ? (
                      <Gallery p={product} locked={false} />
                    ) : (
                      <Pictures
                        images={form.images}
                        busy={busy}
                        setBusy={setBusy}
                        write={(images, indices) => {
                          if (!indices) {
                            patch({ images })
                            return
                          }
                          const refs = new Map(
                            indices.map((from, to) => [
                              `new-${from}`,
                              `new-${to}`,
                            ]),
                          )
                          const description = remap(form.description, refs)
                          const variants = form.variants.map((v) => ({
                            ...v,
                            image_ref: refs.get(v.image_ref ?? "") ?? "",
                          }))
                          if (
                            images.length < form.images.length &&
                            (form.description !== description ||
                              form.variants.some(
                                (v, i) => v.image_ref && !variants[i].image_ref,
                              )) &&
                            !confirm(
                              "移除图片将同步更新详情和规格中的图片引用，是否继续？",
                            )
                          )
                            return
                          patch({ images, variants, description })
                        }}
                      />
                    )}
                  </section>
                  <section className="panel p-4 space-y-3 text-sm">
                    <h3 className="font-semibold">02　商品详情</h3>
                    <Details
                      photos={photos}
                      value={form.description}
                      write={(description) => patch({ description })}
                    />
                    <ListingAssistant
                      name={form.name}
                      description={form.description}
                      apply={patch}
                    />
                  </section>
                  <section className="panel p-4 space-y-3 text-sm">
                    <h3 className="font-semibold">
                      03　规格明细 · {form.variants.length} 个 SKU
                    </h3>
                    <VariantGrid
                      photos={photos}
                      rows={form.variants}
                      write={(variants) => patch({ variants })}
                    />
                  </section>
                </fieldset>
              </form>
              <Estimate rows={form.variants} />
            </div>
            <aside className="panel p-4 space-y-3 min-w-0 lg:sticky lg:top-0 lg:max-h-[68dvh] lg:overflow-auto">
              <h3 className="text-sm text-muted-foreground border-b pb-3">
                商品预览
              </h3>
              {photo && (
                <img
                  className="rounded-md aspect-square object-contain"
                  alt="主图预览"
                  src={`data:image/jpeg;base64,${photo}`}
                />
              )}
              <h4 className="font-semibold break-all">
                {form.name || "待填写商品名称"}
              </h4>
              <p className="text-xs text-muted-foreground break-all">
                {form.category || "未分类"} · {form.variants.length} 个 SKU
              </p>
              <Preview
                photos={photos}
                text={form.description || "填写详情后在此预览"}
              />
            </aside>
          </div>
        </div>
        <div className="flex gap-2 items-center justify-end border-t px-4 py-3">
          <Button
            type="button"
            variant="ghost"
            disabled={locked}
            onClick={dismiss}
          >
            取消
          </Button>
          {!product && (
            <Button
              type="button"
              variant="outline"
              disabled={locked}
              onClick={() => store.mutate()}
            >
              保存草稿
            </Button>
          )}
          <Button
            type="submit"
            form="catalog-editor"
            disabled={locked}
            className="bg-teal-700 text-white hover:bg-teal-800"
          >
            保存商品
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

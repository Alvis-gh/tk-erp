import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Sparkles } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { type AiSettings, type Prompt, StudioService } from "@/client"
import { Button } from "@/components/ui/button"
import useAuth from "@/hooks/useAuth"
import { useLocked } from "@/hooks/useLocked"
import { handleError } from "@/utils"

const languages: Prompt["language"][] = [
  "英语",
  "泰语",
  "越南语",
  "马来语",
  "印尼语",
  "菲律宾语",
  "简体中文",
]
export function ListingAssistant({
  name,
  description,
  apply,
}: {
  name: string
  description: string
  apply: (v: { name: string } | { description: string }) => void
}) {
  const { user } = useAuth()
  const locked = useLocked("studio")
  const cache = useQueryClient()
  const [language, choose] = useState<Prompt["language"]>("英语")
  const [notes, write] = useState("")
  const [versions, save] = useState<
    { label: string; text: string; target: "name" | "description" }[]
  >([])
  const [result, setResult] = useState("")
  const [field, setField] = useState<"name" | "description">("description")
  const status = useQuery({
    queryKey: ["ai-settings", user?.id],
    queryFn: async () => (await StudioService.aiSettings()).data,
  })
  const config = status.data
  const set = useMutation({
    mutationFn: (body: AiSettings) => StudioService.setAi({ body }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ["ai-settings"] }),
    onError: handleError.bind(toast.error),
  })
  const compose = useMutation({
    mutationFn: async (body: Prompt) =>
      (await StudioService.compose({ body })).data.message,
    onError: handleError.bind(toast.error),
    onSuccess: (text, body) => {
      const target = body.mode.includes("标题") ? "name" : "description"
      setField(target)
      save((old) =>
        [
          { label: `${body.language} · ${body.mode}`, text, target } as const,
          ...old,
        ].slice(0, 6),
      )
      setResult(text)
    },
  })
  if (locked) return null
  return (
    <details className="border rounded-lg p-3 text-sm">
      <summary className="cursor-pointer text-teal-700 dark:text-teal-300">
        <Sparkles className="inline size-4 mr-1" />
        AI 商品助手 ·{" "}
        {status.isError
          ? "加载失败"
          : !config
            ? "加载中"
            : !config.configured
              ? "未配置"
              : config.enabled
                ? config.model
                : "已停用"}
      </summary>
      <div className="space-y-3 pt-3">
        {status.isError && (
          <Button type="button" onClick={() => status.refetch()}>
            重试
          </Button>
        )}
        {user?.is_superuser && config && (
          <div className="flex flex-wrap gap-2 items-center">
            <label>
              全站模型{" "}
              <select
                className="bg-background border rounded p-1 max-w-48"
                value={config.model}
                disabled={set.isPending || !config.models.length}
                onChange={(e) =>
                  set.mutate({ enabled: config.enabled, model: e.target.value })
                }
              >
                {!config.models.includes(config.model) && (
                  <option value={config.model}>请选择模型</option>
                )}
                {config.models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!config.configured || set.isPending}
              onClick={() =>
                set.mutate({ enabled: !config.enabled, model: config.model })
              }
            >
              {config.enabled ? "全站停用" : "全站启用"}
            </Button>
          </div>
        )}
        {!config?.configured && (
          <p className="text-xs text-muted-foreground">
            管理员可在服务端配置 TK_AI_ENDPOINT、TK_AI_KEY 和
            TK_AI_MODEL。请勿在商品资料中填写密钥。
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          生成或翻译时会把下方资料、任务和语言发送给已配置的 AI
          服务，可能产生费用。请先检查资料，结果需审核后应用。
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            write(
              [name, description.replace(/!\[图片\]\(photo:[a-z0-9-]+\)/g, "")]
                .join("\n")
                .trim()
                .slice(0, 4000),
            )
          }
        >
          带入当前标题和详情
        </Button>
        <textarea
          className="border rounded p-2 w-full"
          aria-label="AI 商品资料"
          value={notes}
          onChange={(e) => write(e.target.value)}
          placeholder="仅填写要发送的商品资料"
          maxLength={4000}
        />
        <div className="flex flex-wrap gap-2">
          <select
            className="rounded border bg-background"
            aria-label="生成语言"
            value={language}
            onChange={(e) => choose(e.target.value as Prompt["language"])}
          >
            {languages.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          {(
            [
              "生成标题",
              "生成描述",
              "翻译原文",
              "提炼三条卖点",
              "润色标题",
            ] as const
          ).map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              disabled={
                !config?.enabled ||
                !config.configured ||
                !notes.trim() ||
                compose.isPending ||
                set.isPending
              }
              onClick={() => compose.mutate({ language, mode, text: notes })}
            >
              {mode}
            </Button>
          ))}
        </div>
        {compose.isPending && <p>正在生成…</p>}
        {!!versions.length && (
          <details>
            <summary>
              对照最近 {versions.length} 版文案（关闭编辑器后清空）
            </summary>
            <div className="grid gap-2 sm:grid-cols-2">
              {versions.map((v, i) => (
                <div
                  className="border p-3 rounded-md"
                  key={v.label + String(i)}
                >
                  <strong>{v.label}</strong>
                  <p className="whitespace-pre-wrap break-all max-h-40 overflow-auto">
                    {v.text}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setField(v.target)
                      setResult(v.text)
                    }}
                  >
                    载入审核
                  </Button>
                </div>
              ))}
            </div>
          </details>
        )}
        {result && (
          <>
            <textarea
              className="w-full border rounded p-2"
              rows={4}
              aria-label="审核 AI 结果"
              value={result}
              onChange={(e) => setResult(e.target.value)}
            />
            <Button
              type="button"
              onClick={() => {
                if (field === "name" && result.length > 150)
                  return toast.error("请将标题缩短至 150 字内")
                if (
                  (field === "name" ? name : description) &&
                  !confirm("使用审核后的文案覆盖当前内容？")
                )
                  return
                apply(
                  field === "name" ? { name: result } : { description: result },
                )
                setResult("")
              }}
            >
              应用到商品{field === "name" ? "标题" : "详情"}
            </Button>
          </>
        )}
      </div>
    </details>
  )
}

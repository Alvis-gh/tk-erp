export const amount = (n: number) => (n / 100).toFixed(2)
export const cents = (s: string) => Math.round(Number(s) * 100)
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export const businessDate = (back = 0) =>
  new Date(Date.now() + 28800000 - back * 86400000).toISOString().slice(0, 10)

export const quote = (s: string) =>
  `"${/^\s*[=+@－＋＝＠-]|^[\t\r\n]/.test(s) ? "'" : ""}${s.replace(/"/g, '""')}"`

export function downloadCsv(lines: string[], name: string) {
  download(
    new Blob(["\uFEFF", lines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
    name,
  )
}

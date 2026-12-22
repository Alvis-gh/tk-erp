import { useEffect, useState } from "react"

// Keep inputs responsive and avoid starting a request for each keystroke.
export function useSearchTerm() {
  const [input, setInput] = useState("")
  const [term, commit] = useState("")
  const trimmed = input.trim()
  useEffect(() => {
    if (trimmed === term) return
    if (!trimmed) {
      commit("")
      return
    }
    const timer = setTimeout(() => commit(trimmed), 250)
    return () => clearTimeout(timer)
  }, [trimmed, term])
  return [
    input,
    setInput,
    trimmed ? term : "",
    trimmed !== "" && trimmed !== term,
  ] as const
}

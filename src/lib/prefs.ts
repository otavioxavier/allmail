import { useEffect, useState } from "react"

export type Prefs = { allowImages: boolean; muted: string[] }
const KEY = "allmail:prefs:v2"

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try { return { allowImages: true, muted: [], ...JSON.parse(localStorage.getItem(KEY) ?? "{}") } } catch { return { allowImages: true, muted: [] } }
  })
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(prefs)), [prefs])
  return [prefs, setPrefs] as const
}

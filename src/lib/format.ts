export function senderName(from: string) {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/)
  return (m?.[1] || m?.[2] || from).trim() || "—"
}

export function senderEmail(from: string) {
  return from.match(/<([^>]+)>/)?.[1] ?? from
}

export function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/)
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
}

export function shortDate(ms: number) {
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { day: "2-digit", month: "short" })
  return d.toLocaleDateString()
}

export function fullDate(ms: number) {
  return new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
}

export function quoteReply(m: { from: string; date: number; text: string | null }) {
  const body = (m.text ?? "").split("\n").map((l) => `> ${l}`).join("\n")
  return `\n\nEm ${fullDate(m.date)}, ${m.from} escreveu:\n${body}`
}

/** Gmail snippets arrive HTML-escaped (`It&#39;s`). */
export function decodeEntities(s: string) {
  if (!s.includes("&")) return s
  const t = document.createElement("textarea")
  t.innerHTML = s
  return t.value
}

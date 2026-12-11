import { openUrl } from "@tauri-apps/plugin-opener"

const ALLOWED = new Set(["http:", "https:", "mailto:"])

/** Normalizes a link clicked in an email. Returns null for anything that must not be opened. */
export function safeLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim()
  if (!s || s.startsWith("#") || s.length > 4096) return null
  let u: URL
  try { u = new URL(s) } catch { return null }
  return ALLOWED.has(u.protocol) ? u.href : null
}

/** Opens an http(s)/mailto URL in the system default handler. Resolves false when the URL is refused. */
export async function openExternal(raw: unknown): Promise<boolean> {
  const url = safeLink(raw)
  if (!url) return false
  await openUrl(url)
  return true
}

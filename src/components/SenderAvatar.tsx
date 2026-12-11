import { useEffect, useState } from "react"
import { senderEmail } from "@/lib/format"
import { cn } from "@/lib/utils"

const FREEMAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "uol.com.br", "bol.com.br", "terra.com.br"])
const hashes = new Map<string, string>()

/** `e.mail.shopee.com.br` -> `shopee.com.br` (keeps 3 labels for com.br, co.uk style suffixes). */
function parentDomain(d: string) {
  const l = d.split(".")
  const n = l.length >= 3 && l[l.length - 1].length === 2 && ["com", "co", "org", "net", "gov", "edu"].includes(l[l.length - 2]) ? 3 : 2
  return l.slice(-n).join(".")
}

async function sha256(v: string) {
  const hit = hashes.get(v)
  if (hit) return hit
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
  hashes.set(v, hex)
  return hex
}

// minSize: reject smaller images; reject: reject images of exactly this size (a service's placeholder).
type Source = { url: string; minSize: number; reject?: number }

/**
 * Real sender picture. Order: Gravatar, Google's icon service, the site's apple-touch-icon, DuckDuckGo, then favicon.ico.
 * Google answers "no icon" with a 16px globe (and a 404 that WebKit still draws), so anything
 * from it smaller than 32px is rejected; the site's own URLs fail properly with an HTML 404.
 */
export function SenderAvatar({ from, fallback, enabled = true, className }: { from: string; fallback: string; enabled?: boolean; className?: string }) {
  const email = senderEmail(from).trim().toLowerCase()
  const domain = email.split("@")[1] ?? ""
  const [state, setState] = useState<{ email: string; sources: Source[]; i: number }>({ email: "", sources: [], i: 0 })

  useEffect(() => {
    if (!enabled || !email.includes("@")) return
    let live = true
    sha256(email).then((h) => {
      if (!live) return
      const sources: Source[] = [{ url: `https://gravatar.com/avatar/${h}?s=256&d=404`, minSize: 0 }]
      if (domain && !FREEMAIL.has(domain)) {
        const parent = parentDomain(domain)
        const gs = (d: string) => `https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&url=${encodeURIComponent(`https://${d}`)}&size=256`
        sources.push({ url: gs(domain), minSize: 32 })
        if (parent !== domain) sources.push({ url: gs(parent), minSize: 32 })
        sources.push({ url: `https://${parent}/apple-touch-icon.png`, minSize: 0 })
        sources.push({ url: `https://www.${parent}/apple-touch-icon.png`, minSize: 0 })
        // DuckDuckGo has real icons Google lacks (e.g. facebookmail.com); its "no icon" placeholder is a 48px grey arrow.
        const dd = (d: string) => `https://icons.duckduckgo.com/ip3/${d}.ico`
        sources.push({ url: dd(domain), minSize: 0, reject: 48 })
        if (parent !== domain) sources.push({ url: dd(parent), minSize: 0, reject: 48 })
        sources.push({ url: `https://${parent}/favicon.ico`, minSize: 0 })
        sources.push({ url: `https://www.${parent}/favicon.ico`, minSize: 0 })
      }
      setState({ email, sources, i: 0 })
    })
    return () => { live = false }
  }, [email, domain, enabled])

  const cur = enabled && state.email === email ? state.sources[state.i] : undefined
  const next = () => setState((s) => ({ ...s, i: s.i + 1 }))
  return (
    <span className={cn("relative flex size-9 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-muted text-sm text-muted-foreground", className)}>
      {fallback}
      {cur && (
        <img
          key={cur.url}
          src={cur.url}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={next}
          onLoad={(e) => { const w = e.currentTarget.naturalWidth; if (w < cur.minSize || w === cur.reject) next() }}
          className="absolute inset-0 size-full rounded-full bg-white object-cover"
        />
      )}
    </span>
  )
}

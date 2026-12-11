import { useEffect, useId, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import DOMPurify from "dompurify"
import { ArchiveIcon, BellOffIcon, CheckIcon, ForwardIcon, InboxIcon, MoreHorizontalIcon, ReplyIcon, Trash2Icon } from "lucide-react"
import { openExternal } from "@/lib/safe-url"
import { toast } from "sonner"
import { api, type Msg, type Thread, type ThreadAction } from "@/lib/api"
import { fullDate, initials, senderEmail, senderName } from "@/lib/format"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { SenderAvatar } from "@/components/SenderAvatar"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { measureHeight } from "@/lib/measure"
import { DARK_CANVAS, hasOwnColors } from "@/lib/email-theme"
import { useTheme } from "next-themes"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

type Props = {
  thread: Thread | null
  onAction: (t: Thread, a: ThreadAction) => void
  onReply: (t: Thread, m: Msg) => void
  onForward: (t: Thread, m: Msg) => void
  onSender: (from: string) => void
  unsubscribed: Set<string>
  onUnsubscribed: (account: string, from: string) => void
  allowImages: boolean
}

function Body({ m, allowImages }: { m: Msg; allowImages: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const id = useId()
  const nonce = useMemo(() => crypto.randomUUID().replace(/-/g, ""), [])
  const [h, setH] = useState(120)
  const { resolvedTheme } = useTheme()

  const doc = useMemo(() => {
    if (!m.html) return `<pre style="white-space:pre-wrap;font:14px -apple-system,system-ui,sans-serif;margin:0">${DOMPurify.sanitize(m.text ?? "")}</pre>`
    return DOMPurify.sanitize(m.html, { FORBID_TAGS: ["style", "form", "script"], FORBID_ATTR: ["srcset"] })
  }, [m])

  // Only our own nonce'd script may run in the frame (the mail is sanitized and the CSP blocks any
  // other script). It reports the content height, which is what sizes the frame.
  const sizer = `<script nonce="${nonce}">(function(){var measure=${measureHeight.toString()};var last=0;function m(){var h=measure(document);if(h&&Math.abs(h-last)>1){last=h;parent.postMessage({allmailH:h,id:${JSON.stringify(id)}},"*")}}addEventListener("load",m,true);document.fonts&&document.fonts.ready.then(m);new ResizeObserver(m).observe(document.documentElement);new ResizeObserver(m).observe(document.body);[0,200,800,2000,5000].forEach(function(t){setTimeout(m,t)});m();function L(e){var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(!a)return;var h=a.getAttribute("href")||"";e.preventDefault();if(e.isTrusted&&h&&h.charAt(0)!=="#")parent.postMessage({allmailLink:a.href,id:${JSON.stringify(id)}},"*")}document.addEventListener("click",L,true);document.addEventListener("auxclick",L,true);document.addEventListener("mouseover",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(a&&!a.title)a.title=a.href})})()</script>`
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; img-src data: cid: ${allowImages ? "https: http:" : ""}; style-src 'unsafe-inline'`
  // Dark theme: emails without colors of their own follow the theme; styled emails stay light on purpose (rounded card).
  const themed = resolvedTheme === "dark" && !hasOwnColors(doc)
  const darkCss = themed ? `html{color-scheme:dark;background:${DARK_CANVAS.bg};color:${DARK_CANVAS.fg}}a{color:${DARK_CANVAS.link}}` : "html{color-scheme:light}"
  const srcDoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${darkCss}body{margin:0;font:14px -apple-system,system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}html{overflow:hidden}html,body{height:auto!important;min-height:0!important}body{display:flow-root}[style*="vh"]{height:auto!important;min-height:0!important}</style>${doc}${sizer}`

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow) return
      const d = e.data as { allmailH?: number; allmailLink?: string; id?: string } | null
      if (!d || d.id !== id) return
      if (typeof d.allmailH === "number") setH(Math.min(d.allmailH + 4, 30000))
      else if (typeof d.allmailLink === "string") openExternal(d.allmailLink).catch((err) => toast.error(String(err)))
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [id])

  return (
    <iframe
      ref={frame}
      sandbox="allow-scripts allow-same-origin"
      srcDoc={srcDoc}
      className={resolvedTheme === "dark" && !themed ? "w-full rounded-lg border-0" : "w-full border-0"}
      style={{ height: h }}
      title="mensagem"
    />
  )
}

async function unsubscribe(account: string, m: Msg, onDone: (account: string, from: string) => void) {
  if (!m.list_unsubscribe) return
  const t = toast.loading("Cancelando inscrição…")
  try {
    const r = await api.unsubscribe(account, m.list_unsubscribe, m.list_unsubscribe_post)
    if (r.startsWith("open:")) { if (!(await openExternal(r.slice(5)))) throw new Error("Link de cancelamento inválido"); toast.success("Abrimos a página de cancelamento no navegador", { id: t }) }
    else { toast.success("Inscrição cancelada", { id: t }); onDone(account, m.from) }
  } catch (e) {
    toast.error(String(e), { id: t })
  }
}

export function Reader({ thread, onAction, onReply, onForward, onSender, unsubscribed, onUnsubscribed, allowImages }: Props) {
  const { data: msgs, isLoading } = useQuery({
    queryKey: ["thread", thread?.account, thread?.id],
    queryFn: () => api.thread(thread!.account, thread!.id),
    enabled: !!thread,
    staleTime: 10 * 60_000,
    gcTime: 60 * 60_000,
  })

  if (!thread) {
    return (
      <div className="flex h-full flex-col">
        <div data-tauri-drag-region className="h-9 shrink-0" />
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon"><InboxIcon /></EmptyMedia>
            <EmptyTitle>Nenhuma mensagem selecionada</EmptyTitle>
            <EmptyDescription>Use <Kbd>J</Kbd> <Kbd>K</Kbd> para navegar.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  const last = msgs?.[msgs.length - 1]
  const unsub = msgs?.slice().reverse().find((m) => m.list_unsubscribe)

  return (
    <div className="flex h-full flex-col">
      <div data-tauri-drag-region className="flex h-12 shrink-0 items-end justify-end gap-2 px-4 pb-1">
        <ButtonGroup>
          <Tooltip>
            <TooltipTrigger render={<Button size="icon" variant="ghost" onClick={() => onAction(thread, "archive")} />}><ArchiveIcon /></TooltipTrigger>
            <TooltipContent>Arquivar <Kbd>E</Kbd></TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<Button size="icon" variant="ghost" onClick={() => onAction(thread, "trash")} />}><Trash2Icon /></TooltipTrigger>
            <TooltipContent>Lixeira <Kbd>⌫</Kbd></TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<Button size="icon" variant="ghost" disabled={!last} onClick={() => last && onReply(thread, last)} />}><ReplyIcon /></TooltipTrigger>
            <TooltipContent>Responder <Kbd>R</Kbd></TooltipContent>
          </Tooltip>
        </ButtonGroup>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="icon" variant="ghost" />}><MoreHorizontalIcon /></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={!last} onClick={() => last && onForward(thread, last)}><ForwardIcon /> Encaminhar</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAction(thread, "unread")}>Marcar como não lido</DropdownMenuItem>
            <DropdownMenuItem disabled={!unsub} onClick={() => unsub && unsubscribe(thread.account, unsub, onUnsubscribed)}><BellOffIcon /> Cancelar inscrição</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Separator />
      <div className="selectable min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <h1 className="mb-2 text-xl font-semibold">{thread.subject || "(sem assunto)"}</h1>
        {unsub && (() => {
          const done = unsubscribed.has(`${thread.account}:${senderEmail(unsub.from)}`)
          return (
            <div className="mb-4 flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs">
              {done ? <CheckIcon className="size-3.5 shrink-0 text-green-600" /> : <BellOffIcon className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="flex-1 text-muted-foreground">
                {done ? `Inscrição cancelada: você não receberá mais emails de ${senderName(unsub.from)}.` : `Esta é uma lista de emails de ${senderName(unsub.from)}.`}
              </span>
              {!done && <Button size="sm" variant="outline" onClick={() => unsubscribe(thread.account, unsub, onUnsubscribed)}>Cancelar inscrição</Button>}
            </div>
          )
        })()}
        {isLoading && <Skeleton className="h-40 w-full" />}
        {msgs && (
          <Accordion key={thread.id} defaultValue={[msgs[msgs.length - 1].id]} multiple>
            {msgs.map((m) => (
              <AccordionItem key={m.id} value={m.id}>
                <AccordionTrigger>
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      role="button"
                      tabIndex={0}
                      title={`Ver todos os emails de ${senderEmail(m.from)}`}
                      onClick={(e) => { e.stopPropagation(); onSender(m.from) }}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onSender(m.from) } }}
                      className="shrink-0 cursor-pointer rounded-full transition hover:ring-2 hover:ring-ring"
                    >
                      <SenderAvatar from={m.from} fallback={initials(senderName(m.from))} enabled={allowImages} className="size-8" />
                    </span>
                    <div className="min-w-0 text-left">
                      <div className="truncate font-medium">{senderName(m.from)}</div>
                      <div className="truncate text-xs text-muted-foreground">Para: {m.to} · {fullDate(m.date)}</div>
                    </div>
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <Body m={m} allowImages={allowImages} />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>
    </div>
  )
}

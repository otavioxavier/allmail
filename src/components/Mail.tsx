import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTheme } from "next-themes"
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification"
import { toast } from "sonner"
import { api, type Msg, type Thread, type ThreadAction } from "@/lib/api"
import { quoteReply, senderEmail, senderName } from "@/lib/format"
import { useMailbox } from "@/lib/mailbox"
import { usePrefs } from "@/lib/prefs"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Composer, type Draft } from "@/components/Composer"
import { Permissions, PERMISSIONS_SEEN } from "@/components/Permissions"
import { Palette } from "@/components/Palette"
import { Reader } from "@/components/Reader"
import { Settings } from "@/components/Settings"
import { ThreadList } from "@/components/ThreadList"
import { Welcome } from "@/components/Welcome"

const THREAD_FRESH = 10 * 60_000
const threadQuery = (t: Pick<Thread, "account" | "id">) => ({
  queryKey: ["thread", t.account, t.id],
  queryFn: () => api.thread(t.account, t.id),
  staleTime: THREAD_FRESH,
  gcTime: 60 * 60_000,
})

export function Mail({ accounts }: { accounts: string[] }) {
  const qc = useQueryClient()
  const { theme, setTheme } = useTheme()
  const [prefs, setPrefs] = usePrefs()
  const [filter, setFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [debounced, setDebounced] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [selected, setSelected] = useState<Thread | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [settings, setSettings] = useState(false)
  const [permissions, setPermissions] = useState(() => !localStorage.getItem(PERMISSIONS_SEEN))
  const [palette, setPalette] = useState(false)
  const [adding, setAdding] = useState(false)
  const [senderFilter, setSenderFilter] = useState<string | null>(null)
  const [unsubscribed, setUnsubscribed] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("allmail:unsub") ?? "[]")) } catch { return new Set() }
  })
  const [purge, setPurge] = useState<{ account: string; email: string; name: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [purging, setPurging] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const key = (t: Thread) => `${t.account}:${t.id}`

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 350); return () => clearTimeout(t) }, [search])
  const scope = filter === "all" || !accounts.includes(filter) ? accounts : [filter]

  const query = senderFilter ? `from:${senderFilter}` : debounced
  const inbox = useMailbox(scope, query)
  const threads = useMemo(() => inbox.threads.filter((t) => !unreadOnly || t.unread), [inbox.threads, unreadOnly])

  // Native notifications for new unread mail (after the first load).
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!inbox.ready || query) return
    const unread = inbox.threads.filter((t) => t.unread)
    if (seen.current) {
      const fresh = unread.filter((t) => !seen.current!.has(`${t.account}:${t.id}`) && !prefs.muted.includes(t.account))
      if (fresh.length) {
        ;(async () => {
          if (!(await isPermissionGranted()) && (await requestPermission()) !== "granted") return
          fresh.slice(0, 3).forEach((t) => sendNotification({ title: senderName(t.from), body: t.subject || t.snippet }))
        })()
      }
    }
    seen.current = new Set(unread.map((t) => `${t.account}:${t.id}`))
  }, [inbox.threads, inbox.ready, query, prefs.muted])

  const patchInbox = inbox.patch

  // Preload message bodies so opening a thread is instant: neighbours of the selection first
  // (J/K navigation), then the top of the list, two requests at a time once the list has settled.
  useEffect(() => {
    if (inbox.syncing || inbox.loadingMore) return
    let live = true
    const at = selected ? threads.findIndex((t) => t.id === selected.id) : -1
    const near = at >= 0 ? threads.slice(Math.max(0, at - 2), at + 8) : []
    const todo = [...near, ...threads.slice(0, 40)].filter((t, i, all) => all.indexOf(t) === i && !qc.getQueryData(["thread", t.account, t.id]))
    let n = 0
    const worker = async () => {
      while (live && n < todo.length) await qc.prefetchQuery(threadQuery(todo[n++])).catch(() => {})
    }
    const timer = setTimeout(() => { worker(); worker() }, 400)
    return () => { live = false; clearTimeout(timer) }
  }, [threads, selected, inbox.syncing, inbox.loadingMore, qc])

  const select = useCallback((t: Thread) => {
    setSelected(t)
    if (t.unread) {
      patchInbox((l) => l.map((x) => (x.id === t.id ? { ...x, unread: false } : x)))
      api.modify(t.account, t.id, "read").catch(() => {})
    }
  }, [patchInbox])

  const act = useCallback(async (t: Thread, a: ThreadAction) => {
    const removes = a === "archive" || a === "trash"
    if (removes) {
      const i = threads.findIndex((x) => x.id === t.id)
      inbox.remove([t])
      if (selected?.id === t.id) setSelected(threads[i + 1] ?? threads[i - 1] ?? null)
    } else {
      patchInbox((l) => l.map((x) => (x.id === t.id ? { ...x, unread: a === "unread" } : x)))
    }
    try {
      await api.modify(t.account, t.id, a)
      if (removes) {
        toast(a === "archive" ? "Arquivado" : "Movido para a lixeira", {
          action: { label: "Desfazer", onClick: async () => { await api.modify(t.account, t.id, a === "archive" ? "unarchive" : "untrash"); inbox.restore([t]) } },
        })
      }
    } catch (e) {
      toast.error(String(e))
      inbox.restore(removes ? [t] : [])
      inbox.refetch()
    }
  }, [threads, selected, patchInbox, inbox])

  const changeMode = (v: boolean) => { setSelectMode(v); setChecked(new Set()) }
  const toggle = (t: Thread) => setChecked((c) => { const n = new Set(c); n.has(key(t)) ? n.delete(key(t)) : n.add(key(t)); return n })
  const selectAll = () => setChecked((c) => (c.size === threads.length ? new Set() : new Set(threads.map(key))))
  async function bulkTrash() {
    const items = threads.filter((t) => checked.has(key(t)))
    if (!items.length) return
    if (selected && checked.has(key(selected))) setSelected(null)
    changeMode(false)
    // Cache is rewritten once for the whole batch, not once per thread.
    inbox.remove(items)
    const results = await Promise.allSettled(items.map((t) => api.modify(t.account, t.id, "trash")))
    const ok = items.filter((_, i) => results[i].status === "fulfilled")
    const failed = items.filter((_, i) => results[i].status === "rejected")
    if (failed.length) { toast.error(`${failed.length} não puderam ser movidas`); inbox.restore(failed) }
    if (ok.length) {
      toast(`${ok.length} movida${ok.length === 1 ? "" : "s"} para a lixeira`, {
        action: { label: "Desfazer", onClick: async () => { await Promise.allSettled(ok.map((t) => api.modify(t.account, t.id, "untrash"))); inbox.restore(ok) } },
      })
    }
  }

  const reply = useCallback((t: Thread, m: Msg) => {
    const mine = accounts.includes(senderEmail(m.from))
    setDraft({
      account: t.account,
      to: mine ? m.to : m.from,
      subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`,
      body: quoteReply(m),
      thread_id: t.id,
      in_reply_to: m.message_id,
      references: m.references,
    })
  }, [accounts])

  const forward = useCallback((t: Thread, m: Msg) => {
    setDraft({ account: t.account, subject: /^fwd:/i.test(t.subject) ? t.subject : `Fwd: ${t.subject}`, body: `\n\n---------- Mensagem encaminhada ----------\nDe: ${m.from}\nAssunto: ${m.subject}\n\n${m.text ?? ""}` })
  }, [])

  const replyToSelected = useCallback(async () => {
    if (!selected) return
    const msgs = await qc.fetchQuery({ ...threadQuery(selected) })
    reply(selected, msgs[msgs.length - 1])
  }, [selected, qc, reply])

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setPalette((p) => !p); return }
      if ((e.metaKey || e.ctrlKey) && e.key === ",") { e.preventDefault(); setSettings(true); return }
      const el = e.target as HTMLElement
      if (selectMode && e.key === "Escape") { changeMode(false); return }
      if (el.closest("input, textarea, [role=dialog], [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return
      const i = selected ? threads.findIndex((t) => t.id === selected.id) : -1
      switch (e.key) {
        case "j": threads[i + 1] && select(threads[i + 1]); break
        case "k": threads[i - 1] && select(threads[i - 1]); break
        case "e": selected && act(selected, "archive"); break
        case "Backspace": case "#": selected && act(selected, "trash"); break
        case "r": replyToSelected(); break
        case "c": e.preventDefault(); setDraft({ account: scope[0] }); break
        case "/": e.preventDefault(); document.getElementById("search")?.focus(); break
        default: return
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [threads, selected, select, act, replyToSelected, scope, selectMode])

  const onUnsubscribed = useCallback((account: string, from: string) => {
    const email = senderEmail(from)
    setUnsubscribed((u) => { const n = new Set(u).add(`${account}:${email}`); localStorage.setItem("allmail:unsub", JSON.stringify([...n])); return n })
    setPurge({ account, email, name: senderName(from) })
  }, [])

  const openSender = useCallback((from: string) => { setSearch(""); setSenderFilter(senderEmail(from)); setSelected(null) }, [])

  if (adding) {
    return <Welcome onCancel={() => setAdding(false)} onAdded={() => { setAdding(false); qc.invalidateQueries({ queryKey: ["accounts"] }) }} />
  }

  async function purgeSender() {
    if (!purge) return
    setPurging(true)
    try {
      const n = await api.trashFromSender(purge.account, purge.email)
      const same = (from: string) => senderEmail(from).toLowerCase() === purge.email.toLowerCase()
      if (selected && selected.account === purge.account && same(selected.from)) setSelected(null)
      await inbox.removeSender(purge.account, same)
      toast.success(`${n} email${n === 1 ? "" : "s"} de ${purge.name} movido${n === 1 ? "" : "s"} para a lixeira`)
    } catch (e) {
      toast.error(String(e))
    } finally {
      setPurging(false)
      setPurge(null)
    }
  }

  const needsReauth = inbox.error && String(inbox.error).includes("reauth")

  return (
    <div className="h-full bg-background text-sm">
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize="36%" minSize="26%" maxSize="55%">
          <div className="flex h-full flex-col">
            {!!inbox.error && (
              <Alert variant="destructive" className="m-2 mt-10 w-auto">
                <AlertDescription className="flex items-center justify-between gap-2">
                  <span className="selectable line-clamp-2">{needsReauth ? "Uma conta expirou. Reconecte em Configurações." : String(inbox.error)}</span>
                  <Button size="sm" variant="outline" onClick={() => (needsReauth ? setSettings(true) : inbox.refetch())}>{needsReauth ? "Abrir" : "Tentar de novo"}</Button>
                </AlertDescription>
              </Alert>
            )}
            <div className="min-h-0 flex-1">
              <ThreadList
                accounts={accounts}
                filter={filter} onFilter={setFilter}
                search={search} onSearch={setSearch}
                unreadOnly={unreadOnly} onUnreadOnly={setUnreadOnly}
                threads={threads} loading={!inbox.ready}
                selectedId={selected?.id ?? null}
                onSelect={select} onAction={act} onPrefetch={(t) => qc.prefetchQuery(threadQuery(t))}
                onReply={(t) => { setSelected(t); qc.fetchQuery(threadQuery(t)).then((m) => reply(t, m[m.length - 1])) }}
                onCompose={() => setDraft({ account: scope[0] })}
                onAddAccount={() => setAdding(true)} onRemoveAccount={setRemoving}
                selectMode={selectMode} onSelectMode={changeMode}
                checked={checked} onToggle={toggle} onSelectAll={selectAll} onBulkTrash={bulkTrash}
                hasMore={inbox.hasMore} loadingMore={inbox.loadingMore} onLoadMore={inbox.loadMore} allowImages={prefs.allowImages}
                senderFilter={senderFilter} onClearSender={() => setSenderFilter(null)}
              />
            </div>
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel>
          <Reader thread={selected} onAction={act} onReply={reply} onForward={forward} onSender={openSender} unsubscribed={unsubscribed} onUnsubscribed={onUnsubscribed} allowImages={prefs.allowImages} />
        </ResizablePanel>
      </ResizablePanelGroup>

      <AlertDialog open={!!purge} onOpenChange={(o) => !o && !purging && setPurge(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar todos os emails de {purge?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Sua inscrição foi cancelada. Posso mover para a lixeira todos os emails de {purge?.email} desta conta.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purging}>Manter</AlertDialogCancel>
            <AlertDialogAction disabled={purging} onClick={(e) => { e.preventDefault(); purgeSender() }}>{purging ? "Apagando…" : "Apagar todos"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tem certeza que quer remover {removing}?</AlertDialogTitle>
            <AlertDialogDescription>A conta é desconectada do AllMail e as credenciais salvas neste Mac são apagadas. Seus emails no Gmail não são afetados e você pode conectar de novo quando quiser.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={async () => {
              const email = removing
              setRemoving(null)
              if (!email) return
              try {
                await api.removeAccount(email)
                if (filter === email) setFilter("all")
                await qc.invalidateQueries({ queryKey: ["accounts"] })
                toast.success("Conta removida")
              } catch (e) {
                toast.error(String(e))
              }
            }}>Remover conta</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Composer draft={draft} accounts={accounts} onClose={() => setDraft(null)} />
      <Settings open={settings} onOpenChange={setSettings} accounts={accounts} prefs={prefs} onPrefs={setPrefs} onAddAccount={() => { setSettings(false); setAdding(true) }} onPermissions={() => { setSettings(false); setPermissions(true) }} onRemove={(a) => { setSettings(false); setRemoving(a) }} />
      <Permissions open={permissions} onOpenChange={setPermissions} />
      <Palette
        open={palette} onOpenChange={setPalette} accounts={accounts} threads={inbox.threads}
        onThread={select} onFilter={setFilter} onCompose={() => setDraft({ account: scope[0] })}
        onSettings={() => setSettings(true)} onTheme={() => setTheme(theme === "dark" ? "light" : "dark")} onAddAccount={() => setAdding(true)}
      />
    </div>
  )
}

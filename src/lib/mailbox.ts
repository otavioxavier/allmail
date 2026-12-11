import { useCallback, useEffect, useRef, useState } from "react"
import { api, type Thread } from "@/lib/api"
import { cacheAdd, cacheLoad, cacheRemove, cacheRemoveSender, cacheSave } from "@/lib/cache"

const k = (t: Pick<Thread, "account" | "id">) => `${t.account}:${t.id}`
const REFRESH_MS = 60_000

function merge(prev: Thread[], incoming: Thread[]) {
  const m = new Map(prev.map((t) => [k(t), t]))
  incoming.forEach((t) => m.set(k(t), t))
  return [...m.values()].sort((a, b) => b.date - a.date)
}

/**
 * Mailbox loaded 30 threads at a time: the first page on open (plus the IndexedDB cache),
 * further pages on demand via `loadMore()` as the list is scrolled.
 * `tokens[account]`: string = next page, null = exhausted, undefined = unknown yet.
 */
export function useMailbox(scope: string[], query: string) {
  const [threads, setThreads] = useState<Thread[]>([])
  const [ready, setReady] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const ref = useRef<Thread[]>([])
  const tokens = useRef(new Map<string, string | null>())
  const run = useRef(0)
  const busy = useRef(false)
  const removed = useRef(new Set<string>())
  const scopeKey = scope.join("|")

  const commit = useCallback((fn: (l: Thread[]) => Thread[]) => {
    ref.current = fn(ref.current)
    setThreads(ref.current)
  }, [])

  const updateMore = useCallback(() => {
    const accounts = scopeKey ? scopeKey.split("|") : []
    setHasMore(accounts.some((a) => typeof tokens.current.get(a) === "string"))
  }, [scopeKey])

  const save = useCallback(async () => {
    if (query) return // only the inbox is cached
    const accounts = scopeKey ? scopeKey.split("|") : []
    await cacheSave(accounts.map((account) => ({ account, threads: ref.current.filter((t) => t.account === account), next: tokens.current.get(account) ?? null })))
  }, [scopeKey, query])

  /** First page: picks up new mail and changes, and drops threads gone from the recent range. */
  const refresh = useCallback(async (id: number) => {
    if (busy.current) return
    busy.current = true
    setSyncing(true)
    setError(null)
    try {
      const accounts = scopeKey ? scopeKey.split("|") : []
      const page = await api.page(accounts, {}, query)
      if (id !== run.current) return
      const items = page.threads.filter((t) => !removed.current.has(k(t)))
      const present = new Set(items.map(k))
      const floor = new Map<string, number>()
      accounts.forEach((a) => {
        const own = page.threads.filter((t) => t.account === a)
        if (page.next[a] && own.length) floor.set(a, Math.min(...own.map((t) => t.date)))
      })
      commit((l) => merge(l.filter((t) => { const f = floor.get(t.account); return f === undefined || t.date < f || present.has(k(t)) }), items))
      accounts.forEach((a) => {
        if (tokens.current.get(a) === undefined) tokens.current.set(a, page.next[a] ?? null)
      })
      updateMore()
      setReady(true)
      await save()
    } catch (e) {
      if (id === run.current) { setError(e); setReady(true) }
    } finally {
      if (id === run.current) { busy.current = false; setSyncing(false) }
    }
  }, [scopeKey, query, commit, updateMore, save])

  const loadMore = useCallback(async () => {
    if (busy.current) return
    const id = run.current
    const accounts = (scopeKey ? scopeKey.split("|") : []).filter((a) => typeof tokens.current.get(a) === "string")
    if (!accounts.length) return
    busy.current = true
    setLoadingMore(true)
    try {
      const page = await api.page(accounts, Object.fromEntries(accounts.map((a) => [a, tokens.current.get(a) as string])), query)
      if (id !== run.current) return
      accounts.forEach((a) => tokens.current.set(a, page.next[a] ?? null))
      commit((l) => merge(l, page.threads.filter((t) => !removed.current.has(k(t)))))
      updateMore()
      await save()
    } catch (e) {
      if (id === run.current) setError(e)
    } finally {
      if (id === run.current) { busy.current = false; setLoadingMore(false) }
    }
  }, [scopeKey, query, commit, updateMore, save])

  useEffect(() => {
    const id = ++run.current
    busy.current = false
    removed.current.clear()
    tokens.current.clear()
    ref.current = []
    setThreads([])
    setReady(false)
    setHasMore(false)
    setLoadingMore(false)
    ;(async () => {
      if (!query) {
        const rows = await cacheLoad(scopeKey ? scopeKey.split("|") : [])
        if (id !== run.current) return
        rows.forEach((r) => { if (r.next !== undefined) tokens.current.set(r.account, r.next) })
        const all = rows.flatMap((r) => r.threads).sort((a, b) => b.date - a.date)
        if (all.length) { commit(() => all); setReady(true); updateMore() }
      }
      await refresh(id)
    })()
    const timer = setInterval(() => refresh(id), REFRESH_MS)
    return () => { clearInterval(timer); run.current++; busy.current = false }
  }, [scopeKey, query, refresh, commit, updateMore])

  const refetch = useCallback(() => { refresh(run.current) }, [refresh])
  const patch = useCallback((fn: (l: Thread[]) => Thread[]) => commit(fn), [commit])

  /** Removes threads (archive/trash). The cache is rewritten once, however many threads. */
  const remove = useCallback((items: Thread[]) => {
    items.forEach((t) => removed.current.add(k(t)))
    const gone = new Set(items.map(k))
    commit((l) => l.filter((t) => !gone.has(k(t))))
    return cacheRemove(items)
  }, [commit])

  /** Removes every loaded and cached thread of a sender (after trashing them all). */
  const removeSender = useCallback((account: string, match: (from: string) => boolean) => {
    commit((l) => l.filter((t) => t.account !== account || !match(t.from)))
    return cacheRemoveSender(account, match)
  }, [commit])

  const restore = useCallback((items: Thread[]) => {
    items.forEach((t) => removed.current.delete(k(t)))
    commit((l) => merge(l, items))
    return cacheAdd(items)
  }, [commit])

  return { threads, ready, syncing, loadingMore, hasMore, error, refetch, loadMore, patch, remove, removeSender, restore }
}

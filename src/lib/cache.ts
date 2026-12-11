import type { Thread } from "@/lib/api"

// Inbox cache in IndexedDB: one record per account, so it survives restarts and can hold
// thousands of threads (localStorage cannot).
/** `next`: token of the next unloaded page, null when the account is fully loaded. */
export type Cached = { account: string; threads: Thread[]; next?: string | null }

const DB = "allmail-cache"
const STORE = "inbox"

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "account" })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

export async function cacheLoad(accounts: string[]): Promise<Cached[]> {
  try {
    const db = await open()
    const tx = db.transaction(STORE, "readonly")
    const rows = await Promise.all(accounts.map((a) => new Promise<Cached | undefined>((res) => {
      const r = tx.objectStore(STORE).get(a)
      r.onsuccess = () => res(r.result)
      r.onerror = () => res(undefined)
    })))
    return rows.filter((r): r is Cached => !!r)
  } catch { return [] }
}

export async function cacheSave(rows: Cached[]) {
  if (!rows.length) return
  try {
    const db = await open()
    const tx = db.transaction(STORE, "readwrite")
    rows.forEach((r) => tx.objectStore(STORE).put(r))
    await done(tx)
  } catch { /* cache is best effort */ }
}

/** Removes threads from the cache in a single transaction (one write however many threads). */
export async function cacheRemove(items: Pick<Thread, "account" | "id">[]) {
  if (!items.length) return
  try {
    const byAccount = new Map<string, Set<string>>()
    items.forEach((t) => byAccount.set(t.account, (byAccount.get(t.account) ?? new Set()).add(t.id)))
    const db = await open()
    const tx = db.transaction(STORE, "readwrite")
    const store = tx.objectStore(STORE)
    byAccount.forEach((ids, account) => {
      const r = store.get(account)
      r.onsuccess = () => {
        const row = r.result as Cached | undefined
        if (row) store.put({ ...row, threads: row.threads.filter((t) => !ids.has(t.id)) })
      }
    })
    await done(tx)
  } catch { /* best effort */ }
}

/** Puts threads back (undo), keeping the list sorted newest first. */
export async function cacheAdd(items: Thread[]) {
  if (!items.length) return
  try {
    const byAccount = new Map<string, Thread[]>()
    items.forEach((t) => byAccount.set(t.account, [...(byAccount.get(t.account) ?? []), t]))
    const db = await open()
    const tx = db.transaction(STORE, "readwrite")
    const store = tx.objectStore(STORE)
    byAccount.forEach((add, account) => {
      const r = store.get(account)
      r.onsuccess = () => {
        const row = r.result as Cached | undefined
        if (!row) return
        const ids = new Set(add.map((t) => t.id))
        const threads = [...row.threads.filter((t) => !ids.has(t.id)), ...add].sort((a, b) => b.date - a.date)
        store.put({ ...row, threads })
      }
    })
    await done(tx)
  } catch { /* best effort */ }
}

/** Drops every cached thread from `sender` in `account` (one transaction). */
export async function cacheRemoveSender(account: string, match: (from: string) => boolean) {
  try {
    const db = await open()
    const tx = db.transaction(STORE, "readwrite")
    const store = tx.objectStore(STORE)
    const r = store.get(account)
    r.onsuccess = () => {
      const row = r.result as Cached | undefined
      if (row) store.put({ ...row, threads: row.threads.filter((t) => !match(t.from)) })
    }
    await done(tx)
  } catch { /* best effort */ }
}

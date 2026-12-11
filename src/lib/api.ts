import { invoke as tauriInvoke, type InvokeArgs } from "@tauri-apps/api/core"

/** In dev builds, logs how long each backend command takes (never logs arguments: they can hold emails). */
const invoke: typeof tauriInvoke = import.meta.env.DEV
  ? async <T,>(cmd: string, args?: InvokeArgs) => {
      const t0 = performance.now()
      try {
        return await tauriInvoke<T>(cmd, args)
      } finally {
        console.debug(`[invoke] ${cmd} ${(performance.now() - t0).toFixed(0)}ms`)
      }
    }
  : tauriInvoke

export type Thread = {
  id: string
  account: string
  from: string
  subject: string
  snippet: string
  date: number
  unread: boolean
}

export type Msg = {
  id: string
  from: string
  to: string
  cc: string
  subject: string
  date: number
  message_id: string
  references: string
  html: string | null
  text: string | null
  unread: boolean
  list_unsubscribe: string | null
  list_unsubscribe_post: boolean
}

export type Page = { threads: Thread[]; next: Record<string, string> }

export type Outgoing = {
  account: string
  to: string
  cc?: string
  subject: string
  body: string
  thread_id?: string
  in_reply_to?: string
  references?: string
}

export type ThreadAction = "archive" | "trash" | "read" | "unread" | "unarchive" | "untrash"

export type Account = { email: string; provider: "google" | "imap" }

export const api = {
  accounts: () => invoke<string[]>("list_accounts"),
  keychainStatus: () => invoke<"ready" | "needs_auth">("keychain_status"),
  keychainAuthorize: () => invoke<{ migrated: number; failed: string[] }>("keychain_authorize"),
  accountProviders: () => invoke<Account[]>("list_account_providers"),
  googleConfigured: () => invoke<boolean>("google_configured"),
  addAccount: () => invoke<string>("add_account"),
  addImapAccount: (email: string, appPassword: string) => invoke<string>("add_imap_account", { email, appPassword }),
  openGuide: (email: string) => invoke<void>("open_guide", { email }),
  removeAccount: (email: string) => invoke<void>("remove_account", { email }),
  page: (accounts: string[], tokens: Record<string, string>, query?: string) => invoke<Page>("list_page", { accounts, tokens, query: query || null }),
  trashFromSender: (account: string, sender: string) => invoke<number>("trash_from_sender", { account, sender }),
  unsubscribe: (account: string, headerValue: string, oneClick: boolean) => invoke<string>("unsubscribe", { account, headerValue, oneClick }),
  thread: (account: string, id: string) => invoke<Msg[]>("get_thread", { account, id }),
  modify: (account: string, id: string, action: ThreadAction) => invoke<void>("modify_thread", { account, id, action }),
  send: (msg: Outgoing) => invoke<void>("send_message", { msg }),
}

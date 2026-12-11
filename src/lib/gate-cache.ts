// Last known account list and keychain status, so the app can show the inbox immediately on launch and
// revalidate in the background (stale-while-revalidate). Only the account addresses already shown in the UI
// and the "ready" flag are stored: never passwords or tokens.
const KEY = "allmail:gate:v1"

export type GateSnapshot = { accounts: string[]; keychainReady: boolean }

export function readGate(): GateSnapshot | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null")
    if (v && Array.isArray(v.accounts) && v.accounts.every((a: unknown) => typeof a === "string")) {
      return { accounts: v.accounts, keychainReady: v.keychainReady === true }
    }
  } catch { /* ignore a corrupt entry */ }
  return undefined
}

export function writeGate(g: GateSnapshot) {
  try { localStorage.setItem(KEY, JSON.stringify(g)) } catch { /* best effort */ }
}

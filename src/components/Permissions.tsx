import { useCallback, useEffect, useState } from "react"
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification"
import { openUrl } from "@tauri-apps/plugin-opener"
import { BellIcon, CheckIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"

const NOTIFICATIONS_PANE = "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=dev.allmail.app"
export const PERMISSIONS_SEEN = "allmail:permissions:seen"

type Status = "granted" | "pending" | "unknown"

/** Single place that explains and grants what macOS asks for, instead of scattered prompts. */
export function Permissions({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [notif, setNotif] = useState<Status>("unknown")
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try { setNotif((await isPermissionGranted()) ? "granted" : "pending") } catch { setNotif("unknown") }
  }, [])

  // Re-check while open: the user may flip the switch in System Settings.
  useEffect(() => {
    if (!open) return
    refresh()
    const t = setInterval(refresh, 1500)
    return () => clearInterval(t)
  }, [open, refresh])

  async function grantNotifications() {
    setBusy(true)
    try {
      const r = await requestPermission() // shows the system prompt only the first time
      if (r !== "granted") await openUrl(NOTIFICATIONS_PANE)
    } catch {
      await openUrl(NOTIFICATIONS_PANE).catch(() => {})
    } finally {
      setBusy(false)
      refresh()
    }
  }

  function close(o: boolean) {
    if (!o) localStorage.setItem(PERMISSIONS_SEEN, "1")
    onOpenChange(o)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="items-center text-center sm:text-center">
          <img src="/logo.png" alt="" draggable={false} className="mb-1 size-12 rounded-xl shadow-sm" />
          <DialogTitle>Permissões do AllMail</DialogTitle>
          <DialogDescription>O que o macOS pode pedir enquanto você usa o app.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Item variant="outline">
            <ItemMedia variant="icon"><BellIcon /></ItemMedia>
            <ItemContent>
              <ItemTitle>Notificações</ItemTitle>
              <ItemDescription>Avisa quando chegar email novo.</ItemDescription>
            </ItemContent>
            <ItemActions>
              {notif === "granted" ? (
                <Badge variant="secondary"><CheckIcon /> Concedida</Badge>
              ) : (
                <Button size="sm" disabled={busy} onClick={grantNotifications}>Conceder</Button>
              )}
            </ItemActions>
          </Item>
        </div>
        <DialogFooter>
          <Button onClick={() => close(false)}>Concluir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

import { useEffect, useRef } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArchiveIcon, CheckIcon, ChevronsUpDownIcon, InboxIcon, ListChecksIcon, MailOpenIcon, PenSquareIcon, PlusIcon, ReplyIcon, Trash2Icon, XIcon } from "lucide-react"
import type { Thread, ThreadAction } from "@/lib/api"
import { decodeEntities, initials, senderName, shortDate } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { SenderAvatar } from "@/components/SenderAvatar"
import { Spinner } from "@/components/ui/spinner"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"

type Props = {
  accounts: string[]
  filter: string
  onFilter: (v: string) => void
  search: string
  onSearch: (v: string) => void
  unreadOnly: boolean
  onUnreadOnly: (v: boolean) => void
  threads: Thread[] | undefined
  loading: boolean
  selectedId: string | null
  onSelect: (t: Thread) => void
  onAction: (t: Thread, a: ThreadAction) => void
  onReply: (t: Thread) => void
  onPrefetch: (t: Thread) => void
  onCompose: () => void
  onAddAccount: () => void
  onRemoveAccount: (email: string) => void
  selectMode: boolean
  onSelectMode: (v: boolean) => void
  checked: Set<string>
  onToggle: (t: Thread) => void
  onSelectAll: () => void
  onBulkTrash: () => void
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  allowImages: boolean
  senderFilter: string | null
  onClearSender: () => void
}

export function ThreadList(p: Props) {
  const parent = useRef<HTMLDivElement>(null)
  const rows = p.threads ?? []
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 76, overscan: 8 })
  const items = virt.getVirtualItems()
  const lastIndex = items.length ? items[items.length - 1].index : -1
  // Infinite scroll: ask for the next 30 when the viewport gets near the end of the loaded rows.
  useEffect(() => {
    if (p.hasMore && !p.loadingMore && !p.loading && lastIndex >= rows.length - 6) p.onLoadMore()
  }, [lastIndex, rows.length, p.hasMore, p.loadingMore, p.loading, p])
  const unread = rows.filter((t) => t.unread).length

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div data-tauri-drag-region className="flex h-9 shrink-0 items-center justify-end px-3">
        <img src="/logo.png" alt="AllMail" draggable={false} className="pointer-events-none size-5 rounded-md" />
      </div>
      <div className="flex items-center gap-2 px-3 pb-2">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" className="h-8 min-w-0 flex-1 justify-between gap-1 px-2 text-base font-semibold" />}>
            <span className="truncate">{p.filter === "all" ? "Todas as caixas" : p.filter}</span>
            <ChevronsUpDownIcon className="size-3.5 shrink-0 opacity-50" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Caixas</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => p.onFilter("all")}>
                <InboxIcon /> Todas as caixas {p.filter === "all" && <CheckIcon className="ml-auto" />}
              </DropdownMenuItem>
              {p.accounts.map((a) => (
                <DropdownMenuItem key={a} onClick={() => p.onFilter(a)}>
                  <Avatar className="size-4"><AvatarFallback className="text-[8px]">{a[0].toUpperCase()}</AvatarFallback></Avatar>
                  <span className="truncate">{a}</span>
                  {p.filter === a && <CheckIcon className="ml-auto" />}
                  <button
                    type="button"
                    aria-label={`Remover ${a}`}
                    title="Remover conta"
                    onClick={(e) => { e.stopPropagation(); p.onRemoveAccount(a) }}
                    className={cn("rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive", p.filter !== a && "ml-auto")}
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={p.onAddAccount}><PlusIcon /> Conectar outro email</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {p.selectMode ? (
          <Button size="sm" variant="ghost" onClick={() => p.onSelectMode(false)}><XIcon /> Cancelar</Button>
        ) : (
          <>
            {unread > 0 && (
              <Tooltip>
                <TooltipTrigger render={<Badge variant="secondary" className="cursor-pointer" render={<button type="button" onClick={() => p.onSelectMode(true)} />} />}>{unread}</TooltipTrigger>
                <TooltipContent>Selecionar mensagens</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger render={<Button size="icon" variant="ghost" onClick={() => p.onSelectMode(true)} />}><ListChecksIcon /></TooltipTrigger>
              <TooltipContent>Selecionar</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Button size="icon" variant="ghost" onClick={p.onCompose} />}><PenSquareIcon /></TooltipTrigger>
              <TooltipContent>Novo email <Kbd>C</Kbd></TooltipContent>
            </Tooltip>
          </>
        )}
      </div>
      {p.selectMode && (
        <div className="flex items-center gap-2 px-4 pb-2">
          <Checkbox checked={rows.length > 0 && p.checked.size === rows.length} onCheckedChange={p.onSelectAll} aria-label="Selecionar todas" />
          <span className="flex-1 text-muted-foreground">{p.checked.size} selecionada{p.checked.size === 1 ? "" : "s"}</span>
          <Button size="sm" variant="destructive" disabled={p.checked.size === 0} onClick={p.onBulkTrash}><Trash2Icon /> Lixeira</Button>
        </div>
      )}
      {p.senderFilter && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate">Todos os emails de <b>{p.senderFilter}</b></span>
          <Button size="sm" variant="ghost" className="h-6 px-2" onClick={p.onClearSender}><XIcon /> Voltar</Button>
        </div>
      )}
      <div className="flex items-center gap-2 px-3 pb-2">
        <InputGroup className="h-8 flex-1">
          <InputGroupInput id="search" placeholder="Buscar" value={p.search} onChange={(e) => p.onSearch(e.target.value)} />
          <InputGroupAddon align="inline-end"><Kbd>⌘K</Kbd></InputGroupAddon>
        </InputGroup>
        <ToggleGroup value={p.unreadOnly ? ["unread"] : []} onValueChange={(v) => p.onUnreadOnly(v.includes("unread"))} size="sm" variant="outline">
          <ToggleGroupItem value="unread" aria-label="Somente não lidos">Não lidos</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div ref={parent} className="min-h-0 flex-1 overflow-y-auto">
        {p.loading && (
          <div className="space-y-4 p-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-9 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-full" /></div>
              </div>
            ))}
          </div>
        )}
        <div className="animate-in fade-in duration-300 motion-reduce:animate-none" style={{ height: virt.getTotalSize(), position: "relative" }}>
          {items.map((v) => {
            const t = rows[v.index]
            const name = senderName(t.from)
            const active = p.selectedId === t.id
            return (
              <ContextMenu key={`${t.account}:${t.id}`}>
                <ContextMenuTrigger
                  render={
                    <div
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => p.onPrefetch(t)}
                      onClick={() => (p.selectMode ? p.onToggle(t) : p.onSelect(t))}
                      onKeyDown={(e) => e.key === "Enter" && (p.selectMode ? p.onToggle(t) : p.onSelect(t))}
                      style={{ position: "absolute", top: 0, left: 0, width: "100%", height: v.size, transform: `translateY(${v.start}px)` }}
                      className={cn("flex cursor-default gap-3 border-b px-4 py-3 text-sm", active && !p.selectMode || p.checked.has(`${t.account}:${t.id}`) ? "bg-accent" : "hover:bg-accent/50")}
                    />
                  }
                >
                  <div className="flex w-4 shrink-0 items-start pt-2.5">{p.selectMode ? <Checkbox checked={p.checked.has(`${t.account}:${t.id}`)} aria-label="Selecionar" /> : t.unread && <span className="size-2 rounded-full bg-blue-500" />}</div>
                  <SenderAvatar from={t.from} fallback={initials(name)} enabled={p.allowImages} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <HoverCard>
                        <HoverCardTrigger render={<span className={cn("truncate", t.unread && "font-semibold")} />}>{name}</HoverCardTrigger>
                        <HoverCardContent className="selectable w-auto text-xs">{t.from}</HoverCardContent>
                      </HoverCard>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{shortDate(t.date)}</span>
                    </div>
                    <div className={cn("truncate", t.unread && "font-medium")}>{t.subject || "(sem assunto)"}</div>
                    <div className="flex items-center gap-2">
                      <span className="line-clamp-1 flex-1 text-muted-foreground">{decodeEntities(t.snippet)}</span>
                      {p.filter === "all" && p.accounts.length > 1 && (
                        <Badge variant="outline" className="max-w-24 shrink-0 truncate text-[10px]">{t.account.split("@")[0]}</Badge>
                      )}
                    </div>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onClick={() => p.onReply(t)}><ReplyIcon /> Responder</ContextMenuItem>
                  <ContextMenuItem onClick={() => p.onAction(t, "archive")}><ArchiveIcon /> Arquivar</ContextMenuItem>
                  <ContextMenuItem onClick={() => p.onAction(t, t.unread ? "read" : "unread")}><MailOpenIcon /> Marcar como {t.unread ? "lido" : "não lido"}</ContextMenuItem>
                  <ContextMenuItem variant="destructive" onClick={() => p.onAction(t, "trash")}><Trash2Icon /> Lixeira</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            )
          })}
        </div>
        {p.loadingMore && (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground"><Spinner className="size-3" /> Carregando mais emails…</div>
        )}
      </div>
    </div>
  )
}

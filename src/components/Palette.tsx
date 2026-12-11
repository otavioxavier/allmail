import { MoonIcon, PenSquareIcon, PlusIcon, SettingsIcon, UserIcon } from "lucide-react"
import type { Thread } from "@/lib/api"
import { senderName } from "@/lib/format"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"

type Props = {
  open: boolean
  onOpenChange: (o: boolean) => void
  accounts: string[]
  threads: Thread[]
  onThread: (t: Thread) => void
  onFilter: (v: string) => void
  onCompose: () => void
  onSettings: () => void
  onTheme: () => void
  onAddAccount: () => void
}

export function Palette(p: Props) {
  const run = (fn: () => void) => () => { p.onOpenChange(false); fn() }
  return (
    <CommandDialog open={p.open} onOpenChange={p.onOpenChange}>
      <Command>
        <CommandInput placeholder="Buscar mensagens ou comandos…" />
        <CommandList>
          <CommandEmpty>Nada encontrado.</CommandEmpty>
          <CommandGroup heading="Ações">
            <CommandItem onSelect={run(p.onCompose)}><PenSquareIcon /> Novo email <CommandShortcut>C</CommandShortcut></CommandItem>
            <CommandItem onSelect={run(p.onAddAccount)}><PlusIcon /> Adicionar conta</CommandItem>
            <CommandItem onSelect={run(p.onSettings)}><SettingsIcon /> Configurações <CommandShortcut>⌘,</CommandShortcut></CommandItem>
            <CommandItem onSelect={run(p.onTheme)}><MoonIcon /> Alternar tema</CommandItem>
          </CommandGroup>
          <CommandGroup heading="Contas">
            <CommandItem onSelect={run(() => p.onFilter("all"))}><UserIcon /> Todas as caixas</CommandItem>
            {p.accounts.map((a) => <CommandItem key={a} onSelect={run(() => p.onFilter(a))}><UserIcon /> {a}</CommandItem>)}
          </CommandGroup>
          <CommandGroup heading="Mensagens">
            {p.threads.slice(0, 30).map((t) => (
              <CommandItem key={`${t.account}:${t.id}`} value={`${senderName(t.from)} ${t.subject} ${t.id}`} onSelect={run(() => p.onThread(t))}>
                <span className="font-medium">{senderName(t.from)}</span>
                <span className="truncate text-muted-foreground">{t.subject}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

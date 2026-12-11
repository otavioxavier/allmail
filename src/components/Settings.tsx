import { useTheme } from "next-themes"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Prefs } from "@/lib/prefs"

const SHORTCUTS: [string, string][] = [
  ["J / K", "Próxima / anterior"], ["E", "Arquivar"], ["⌫", "Lixeira"], ["R", "Responder"], ["C", "Novo email"], ["/", "Buscar"], ["⌘K", "Paleta de comandos"], ["⌘,", "Configurações"],
]

type Props = {
  open: boolean
  onOpenChange: (o: boolean) => void
  accounts: string[]
  prefs: Prefs
  onPrefs: (p: Prefs) => void
  onAddAccount: () => void
  onPermissions: () => void
  onRemove: (email: string) => void
}

export function Settings({ open, onOpenChange, accounts, prefs, onPrefs, onAddAccount, onPermissions, onRemove }: Props) {
  const { theme, setTheme } = useTheme()
  const { data: providers } = useQuery({ queryKey: ["account-providers", accounts], queryFn: api.accountProviders })

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Configurações</DialogTitle></DialogHeader>
          <Tabs defaultValue="accounts">
            <TabsList>
              <TabsTrigger value="accounts">Contas</TabsTrigger>
              <TabsTrigger value="notifications">Notificações</TabsTrigger>
              <TabsTrigger value="appearance">Aparência</TabsTrigger>
              <TabsTrigger value="shortcuts">Atalhos</TabsTrigger>
            </TabsList>
            <TabsContent value="accounts" className="space-y-2 pt-4">
              {accounts.map((a) => (
                <Item key={a} variant="outline" size="sm">
                  <ItemMedia><Avatar><AvatarFallback>{a[0].toUpperCase()}</AvatarFallback></Avatar></ItemMedia>
                  <ItemContent><ItemTitle>{a}{providers?.find((p) => p.email === a)?.provider === "imap" && <Badge variant="secondary">Senha de app</Badge>}</ItemTitle></ItemContent>
                  <ItemActions><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => onRemove(a)}>Remover</Button></ItemActions>
                </Item>
              ))}
              <Button variant="outline" onClick={onAddAccount}>Adicionar conta</Button>
            </TabsContent>
            <TabsContent value="notifications" className="space-y-4 pt-4">
              {accounts.map((a) => (
                <div key={a} className="flex items-center justify-between">
                  <Label htmlFor={`n-${a}`}>{a}</Label>
                  <Switch id={`n-${a}`} checked={!prefs.muted.includes(a)} onCheckedChange={(on) => onPrefs({ ...prefs, muted: on ? prefs.muted.filter((m) => m !== a) : [...prefs.muted, a] })} />
                </div>
              ))}
            </TabsContent>
            <TabsContent value="appearance" className="space-y-6 pt-4">
              <RadioGroup value={theme ?? "system"} onValueChange={(v) => setTheme(String(v))}>
                {[["light", "Claro"], ["dark", "Escuro"], ["system", "Sistema"]].map(([v, l]) => (
                  <div key={v} className="flex items-center gap-2"><RadioGroupItem value={v} id={`t-${v}`} /><Label htmlFor={`t-${v}`}>{l}</Label></div>
                ))}
              </RadioGroup>
              <div className="flex items-center justify-between">
                <Label htmlFor="img">Carregar imagens remotas</Label>
                <Switch id="img" checked={prefs.allowImages} onCheckedChange={(v) => onPrefs({ ...prefs, allowImages: v })} />
              </div>
              <div className="flex items-center justify-between">
                <Label>Permissões do sistema</Label>
                <Button size="sm" variant="outline" onClick={onPermissions}>Revisar</Button>
              </div>
            </TabsContent>
            <TabsContent value="shortcuts" className="pt-4">
              <Table>
                <TableBody>
                  {SHORTCUTS.map(([k, d]) => (
                    <TableRow key={k}><TableCell>{d}</TableCell><TableCell className="text-right"><Kbd>{k}</Kbd></TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  )
}

import { useState } from "react"
import { useTheme } from "next-themes"
import { CheckIcon, LockKeyholeIcon, ShieldCheckIcon } from "lucide-react"
import { api } from "@/lib/api"
import LetterGlitch from "@/components/backgrounds/LetterGlitch"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"

const STEPS: { title: string; hint: React.ReactNode }[] = [
  { title: "Autorizar", hint: "Clique no botão abaixo." },
  { title: "Digitar a senha", hint: "A senha que você usa para entrar no Mac." },
  { title: "Permitir sempre", hint: <>No aviso do macOS, escolha <b className="text-foreground">Permitir Sempre</b>.</> },
]

/** One-time authorization to move saved credentials into AllMail's own keychain item. */
export function Authorize({ accounts, onDone }: { accounts: string[]; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const n = accounts.length

  async function authorize() {
    setBusy(true)
    setError(null)
    try {
      const r = await api.keychainAuthorize()
      setFailed(r.failed)
      if (!r.failed.length) onDone()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-background">
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 h-9" />
      <div className="absolute inset-0 opacity-50">
        <LetterGlitch key={String(dark)} lightMode={!dark} backgroundColor={dark ? "#09090b" : "#fafafa"} speed={reduce ? 0 : 1} />
      </div>

      <Card className="relative w-[400px] bg-background/80 backdrop-blur-xl">
        <CardHeader className="items-center text-center">
          <div className="relative mb-2">
            <img src="/logo.png" alt="AllMail" draggable={false} className="size-16 rounded-2xl shadow-sm" />
            <span className="absolute -right-2 -bottom-2 flex size-7 items-center justify-center rounded-full border-2 border-background bg-foreground text-background">
              <LockKeyholeIcon className="size-3.5" />
            </span>
          </div>
          <CardTitle className="text-xl">Autorizar o AllMail</CardTitle>
          <CardDescription>
            Libere o acesso ao chaveiro uma única vez para {n === 1 ? "a sua conta" : `as suas ${n} contas`}. Depois disso, o macOS não pergunta mais.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <ol className="relative flex flex-col gap-4">
            <span aria-hidden className="absolute top-3 bottom-3 left-[13px] w-px bg-border" />
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative flex items-start gap-3">
                <span className="z-10 flex size-7 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium">{i + 1}</span>
                <div className="min-w-0 pt-0.5">
                  <div className="text-sm leading-none font-medium">{s.title}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{s.hint}</div>
                </div>
              </li>
            ))}
          </ol>

          {failed.length > 0 && (
            <Alert variant="destructive">
              <AlertTitle>Algumas contas não foram autorizadas</AlertTitle>
              <AlertDescription className="selectable break-words">{failed.join(", ")}</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Não foi possível autorizar</AlertTitle>
              <AlertDescription className="selectable break-words">{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="flex-col gap-2">
          <Button size="lg" className="w-full" disabled={busy} onClick={authorize}>
            {busy ? <Spinner /> : failed.length ? <ShieldCheckIcon /> : <CheckIcon />}
            {busy ? "Aguardando o macOS…" : failed.length ? "Tentar de novo" : "Autorizar acesso"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">Seus dados ficam só no seu Mac, no chaveiro do sistema.</p>
        </CardFooter>
      </Card>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from "react"
import { ThemeProvider } from "next-themes"
import { emit } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { openUrl } from "@tauri-apps/plugin-opener"
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager"
import { ExternalLink } from "lucide-react"
import { api } from "@/lib/api"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

const TWO_STEP_URL = "https://myaccount.google.com/signinoptions/two-step-verification"
const APP_PASSWORDS_URL = "https://myaccount.google.com/apppasswords"

/** Google shows app passwords as four groups of four letters. */
const APP_PASSWORD = /^[a-z]{4}(\s?[a-z]{4}){3}$/i

export const GUIDE_DONE_EVENT = "guide-account-added"

type Status = { kind: "idle" } | { kind: "connecting" } | { kind: "done" } | { kind: "error"; message: string }

/** Green check that pops in and draws itself; mounted only once a step is complete. */
function DoneBadge({ className }: { className?: string }) {
  return (
    <span className={cn("step-pop flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white", className)}>
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path className="step-check" d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
      </svg>
    </span>
  )
}

function Step({ n, current, done, title, children, onSelect }: {
  n: number
  current: boolean
  done: boolean
  title: string
  children?: React.ReactNode
  onSelect: () => void
}) {
  return (
    <div className={cn("rounded-xl border p-3 transition-[background-color,border-color,opacity] duration-300", current ? "border-foreground/30 bg-muted/60" : "border-transparent opacity-70", done && !current && "border-emerald-500/30")}>
      <button type="button" onClick={onSelect} className="flex w-full items-center gap-2.5 text-left">
        {done ? (
          <DoneBadge />
        ) : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium">{n}</span>
        )}
        <span className={cn("font-medium transition-colors duration-300", done && "text-emerald-600 dark:text-emerald-400")}>{title}</span>
      </button>
      {children && (
        <div className={cn("grid transition-[grid-template-rows] duration-300 ease-out", current ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
          <div inert={!current} className="overflow-hidden">
            <div className="space-y-2.5 pt-2.5 pl-8 text-muted-foreground">{children}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function GuideBody() {
  const email = new URLSearchParams(window.location.search).get("email") ?? ""
  const [step, setStep] = useState(1)
  const [status, setStatus] = useState<Status>({ kind: "idle" })
  const [manual, setManual] = useState("")
  const tried = useRef("")
  const busy = useRef(false)

  const connect = useCallback(async (password: string) => {
    if (busy.current) return
    busy.current = true
    tried.current = password
    setStatus({ kind: "connecting" })
    try {
      await api.addImapAccount(email, password)
      // The password should not linger on the clipboard once it has been used.
      await writeText("").catch(() => {})
      setStatus({ kind: "done" })
      await emit(GUIDE_DONE_EVENT, { email })
      setTimeout(() => getCurrentWindow().close(), 1200)
    } catch (e) {
      setStatus({ kind: "error", message: String(e) })
    } finally {
      busy.current = false
    }
  }, [email])

  // Watch the clipboard: as soon as a password-shaped string shows up, connect with it.
  useEffect(() => {
    if (step < 3 || status.kind === "done") return
    const id = window.setInterval(async () => {
      if (busy.current) return
      const text = (await readText().catch(() => ""))?.trim() ?? ""
      if (APP_PASSWORD.test(text) && text !== tried.current) connect(text)
    }, 800)
    return () => window.clearInterval(id)
  }, [step, status.kind, connect])

  const open = (url: string, next: number) => {
    openUrl(url)
    setStep(next)
  }

  return (
    <div className="flex h-full flex-col bg-background text-sm">
      <div data-tauri-drag-region className="flex h-11 shrink-0 items-center border-b pr-3 pl-20">
        <span data-tauri-drag-region className="font-semibold">Conectar com senha de app</span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        <p className="selectable px-1 pb-1 text-muted-foreground">
          Conta: <span className="font-medium text-foreground">{email || "—"}</span>
        </p>

        <Step n={1} current={step === 1} done={step > 1} title="Ative a verificação em duas etapas" onSelect={() => setStep(1)}>
          <p>O Google só libera senhas de app em contas com verificação em duas etapas.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => openUrl(TWO_STEP_URL)}>
              <ExternalLink /> Abrir configurações
            </Button>
            <Button size="sm" onClick={() => setStep(2)}>Já está ativa</Button>
          </div>
        </Step>

        <Step n={2} current={step === 2} done={step > 2} title="Abra a página de senhas de app" onSelect={() => setStep(2)}>
          <p>Entre com <span className="selectable font-medium text-foreground">{email}</span> se o Google pedir.</p>
          <Button size="sm" onClick={() => open(APP_PASSWORDS_URL, 3)}>
            <ExternalLink /> Abrir página
          </Button>
        </Step>

        <Step n={3} current={step === 3} done={status.kind === "done"} title="Crie e copie a senha" onSelect={() => setStep(3)}>
          <ol className="list-decimal space-y-1 pl-4">
            <li>Dê o nome <span className="font-medium text-foreground">AllMail</span> e clique em Criar.</li>
            <li>Clique em <span className="font-medium text-foreground">Copiar</span> na senha de 16 letras.</li>
          </ol>
          <p>Eu detecto sozinho e conecto a conta.</p>
          <div className="flex gap-2">
            <Input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="ou cole a senha aqui"
              className="selectable"
              autoComplete="off"
              spellCheck={false}
            />
            <Button size="sm" disabled={!manual.trim() || status.kind === "connecting"} onClick={() => connect(manual)}>
              Conectar
            </Button>
          </div>
        </Step>

        {status.kind === "connecting" && (
          <div className="flex items-center gap-2 px-1 py-2 text-muted-foreground"><Spinner /> Conectando…</div>
        )}
        {status.kind === "done" && (
          <Alert className="step-flash border-emerald-500/40">
            <AlertDescription className="flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
              <DoneBadge className="size-5" /> Conta conectada!
            </AlertDescription>
          </Alert>
        )}
        {status.kind === "error" && (
          <Alert variant="destructive">
            <AlertDescription className="selectable break-words">
              {status.message}
              {status.message.includes("recusada") && (
                <span className="mt-1 block text-xs opacity-90">
                  Gere uma nova senha e confira se o email é o mesmo da conta. Em contas de trabalho (Workspace) o administrador pode bloquear senhas de app.
                </span>
              )}
            </AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  )
}

export function Guide() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <GuideBody />
    </ThemeProvider>
  )
}

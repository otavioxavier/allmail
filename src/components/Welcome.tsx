import { useEffect, useState } from "react"
import { listen } from "@tauri-apps/api/event"
import { api } from "@/lib/api"
import { GUIDE_DONE_EVENT } from "@/components/Guide"
import { useTheme } from "next-themes"
import LetterGlitch from "@/components/backgrounds/LetterGlitch"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

export function Welcome({ onAdded, onCancel }: { onAdded: () => void; onCancel?: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<"choose" | "email" | "guide">("choose")
  const [email, setEmail] = useState("")
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches

  // The floating guide reports back here once the app password has been accepted.
  useEffect(() => {
    const un = listen(GUIDE_DONE_EVENT, () => onAdded())
    return () => { un.then((f) => f()) }
  }, [onAdded])

  async function openGuide() {
    setError(null)
    try {
      await api.openGuide(email.trim())
      setMode("guide")
    } catch (e) {
      setError(String(e))
    }
  }

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-background">
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 h-9" />
      <div className="absolute inset-0 opacity-50">
        <LetterGlitch
          key={String(dark)}
          lightMode={!dark}
          backgroundColor={dark ? "#09090b" : "#fafafa"}
          speed={reduce ? 0 : 1}
        />
      </div>
      <Card className="relative w-[360px] bg-background/80 backdrop-blur-xl">
        <CardHeader className="items-center text-center">
          <img src="/logo.png" alt="AllMail" className="mb-2 size-16 rounded-2xl shadow-sm" />
          <CardTitle className="text-xl">AllMail</CardTitle>
          <CardDescription>Todas as suas caixas do Gmail em um só lugar.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Não foi possível conectar</AlertTitle>
              <AlertDescription className="selectable break-words">{error}</AlertDescription>
            </Alert>
          )}
          {mode === "choose" && (
            <>
              <Button size="lg" onClick={() => setMode("email")}>
                Conectar com senha de app
              </Button>
            </>
          )}
          {mode === "email" && (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); openGuide() }}>
              <Input
                type="email"
                autoFocus
                required
                placeholder="seu@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Button size="lg" type="submit" disabled={!email.includes("@")}>Abrir guia passo a passo</Button>
              <Button variant="ghost" type="button" onClick={() => setMode("choose")}>Voltar</Button>
            </form>
          )}
          {mode === "guide" && (
            <>
              <p className="text-center text-sm text-muted-foreground">
                Siga o guia flutuante: ele detecta a senha assim que você copiar e conecta a conta.
              </p>
              <Button variant="outline" onClick={openGuide}>Mostrar o guia de novo</Button>
              <Button variant="ghost" onClick={() => setMode("email")}>Trocar o email</Button>
            </>
          )}
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Cancelar
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

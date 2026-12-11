import { useEffect, useState } from "react"
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import { api } from "@/lib/api"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Welcome } from "@/components/Welcome"
import { Mail } from "@/components/Mail"
import { Authorize } from "@/components/Authorize"
import { readGate, writeGate } from "@/lib/gate-cache"
import { Skeleton } from "@/components/ui/skeleton"

const FADE = "animate-in fade-in duration-300 motion-reduce:animate-none"

// Esqueleto do layout (lista + leitor) enquanto contas/chaveiro carregam: no lugar da tela em branco.
function GateSkeleton() {
  return (
    <div className={`flex h-screen ${FADE}`} role="status" aria-label="Carregando">
      <div className="w-[36%] min-w-64 max-w-[55%] space-y-4 border-r p-4 pt-12">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-9 w-full" />
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-full" /></div>
          </div>
        ))}
      </div>
      <div className="flex-1 space-y-4 p-6 pt-14">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  )
}

function Gate() {
  // Cached snapshot from the last run: renders instantly, then both queries revalidate in the background.
  const [snap] = useState(readGate)
  const { data: accounts, refetch } = useQuery({
    queryKey: ["accounts"], queryFn: api.accounts,
    initialData: snap?.accounts, initialDataUpdatedAt: 0,
  })
  const keychain = useQuery({
    queryKey: ["keychain"], queryFn: api.keychainStatus, enabled: !!accounts?.length, staleTime: Infinity, refetchOnMount: "always",
    initialData: snap?.keychainReady ? ("ready" as const) : undefined, initialDataUpdatedAt: 0,
  })
  useEffect(() => {
    if (accounts) writeGate({ accounts, keychainReady: keychain.data === "ready" })
  }, [accounts, keychain.data])
  if (!accounts) return <GateSkeleton />
  if (accounts.length && (keychain.isLoading || !keychain.data)) return <GateSkeleton />
  if (accounts.length && keychain.data === "needs_auth") return <Authorize accounts={accounts} onDone={() => keychain.refetch()} />
  return <div className={`h-full ${FADE}`}>{accounts.length === 0 ? <Welcome onAdded={() => refetch()} /> : <Mail accounts={accounts} />}</div>
}

export default function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } }))
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Gate />
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

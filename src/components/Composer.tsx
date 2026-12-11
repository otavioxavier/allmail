import { useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"

export type Draft = {
  account?: string
  to?: string
  cc?: string
  subject?: string
  body?: string
  thread_id?: string
  in_reply_to?: string
  references?: string
}

const schema = z.object({
  account: z.string().min(1),
  to: z.string().min(3, "Informe um destinatário"),
  cc: z.string().optional(),
  subject: z.string(),
  body: z.string(),
})
type Values = z.infer<typeof schema>

export function Composer({ draft, accounts, onClose }: { draft: Draft | null; accounts: string[]; onClose: () => void }) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { account: accounts[0], to: "", cc: "", subject: "", body: "" } })
  const { register, handleSubmit, reset, setValue, watch, formState } = form

  useEffect(() => {
    if (draft) reset({ account: draft.account ?? accounts[0], to: draft.to ?? "", cc: draft.cc ?? "", subject: draft.subject ?? "", body: draft.body ?? "" })
  }, [draft, accounts, reset])

  async function submit(v: Values) {
    try {
      await api.send({ ...v, thread_id: draft?.thread_id, in_reply_to: draft?.in_reply_to, references: draft?.references })
      toast.success("Enviado")
      onClose()
    } catch (e) {
      toast.error(`Falha ao enviar: ${e}`)
    }
  }

  return (
    <Dialog open={!!draft} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="selectable sm:max-w-2xl" onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") handleSubmit(submit)() }}>
        <DialogHeader><DialogTitle>{draft?.in_reply_to ? "Responder" : "Nova mensagem"}</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit(submit)}>
          <FieldGroup>
            {accounts.length > 1 && (
              <Field>
                <FieldLabel>De</FieldLabel>
                <Select value={watch("account")} onValueChange={(v) => v && setValue("account", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{accounts.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
            <Field data-invalid={!!formState.errors.to}>
              <FieldLabel htmlFor="to">Para</FieldLabel>
              <Input id="to" autoFocus={!draft?.to} {...register("to")} />
              <FieldError errors={[formState.errors.to]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="cc">Cc</FieldLabel>
              <Input id="cc" {...register("cc")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="subject">Assunto</FieldLabel>
              <Input id="subject" {...register("subject")} />
            </Field>
            <Field>
              <Textarea aria-label="Mensagem" rows={12} className="resize-none" {...register("body")} />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" disabled={formState.isSubmitting}>
                {formState.isSubmitting && <Spinner />} Enviar <Kbd>⌘↵</Kbd>
              </Button>
            </div>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}

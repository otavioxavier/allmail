/**
 * Mede a altura real do conteúdo de um documento de e-mail (roda DENTRO do iframe).
 * Autocontida de propósito: `measureHeight.toString()` é injetada no srcDoc do Reader.
 * Usa o maior entre documentElement (altura automática: inclui margens que vazam do body; NÃO scrollHeight, que nunca encolhe abaixo do iframe), body e o fundo de
 * qualquer descendente (posicionados/flutuantes que não entram no scrollHeight).
 */
export function measureHeight(doc: Document): number {
  const root = doc.documentElement
  const body = doc.body
  if (!body) return 0
  const win = doc.defaultView
  const top = win ? win.scrollY : 0
  let h = Math.max(root.offsetHeight, root.getBoundingClientRect().height, body.scrollHeight, body.offsetHeight)
  const els = body.getElementsByTagName("*")
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect()
    if (r.height > 0 && r.bottom + top > h) h = r.bottom + top
  }
  return Math.ceil(h)
}

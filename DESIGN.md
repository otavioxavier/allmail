# AllMail — Design

## Logo

![AllMail](assets/icon.png)

Torre de uma ponte estilo Golden Gate: preto sólido sobre fundo branco, minimalista, sem texto.

| Arquivo | Uso |
|---|---|
| `assets/logo.png` | Mestre quadrado 1024px, fundo branco |
| `assets/icon.png` | Ícone de app 1024px, cantos arredondados (22,5%), fundo transparente nos cantos |
| `assets/logo-original.jpg` | Imagem original gerada (1024px, sem recorte) |
| `public/logo.png` | Logo na interface (tela de boas-vindas) e `apple-touch-icon` |
| `public/favicon.png` | Favicon da janela/web |
| `src-tauri/icons/*` | Ícones do app (`.icns`, `.ico`, PNGs), gerados com `npx tauri icon assets/icon.png` |

### Regras
- Paleta da marca: preto `#000` e branco `#fff`. Sem cores adicionais na logo.
- Use sempre a versão `icon.png` (quadrado branco arredondado): funciona em tema claro e escuro.
- Margem mínima ao redor da torre: ~19% do lado do ícone.
- Não distorcer, recolorir nem adicionar texto/efeitos.
- Para trocar a logo: substitua `assets/icon.png` e rode `npx tauri icon assets/icon.png`; depois apague `src-tauri/icons/android` e `ios` (o app é só desktop) e regenere `public/logo.png` e `public/favicon.png`.

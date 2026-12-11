<p align="center"><img src="assets/icon.png" alt="AllMail" width="128" /></p>

<h1 align="center">AllMail</h1>

Cliente de email minimalista (Tauri 2 + React + shadcn/ui) que agrega várias contas Gmail. Local-first: tokens no Keychain, sem servidor.

## Rodar
```sh
npm install
npm run tauri dev
```

## Configurar o OAuth do Google
1. Google Cloud Console → novo projeto → ativar **Gmail API**.
2. Google Auth Platform → Audience: *External*, modo *Testing*, adicione seus Gmails em *Test users*. Data access: adicione `https://www.googleapis.com/auth/gmail.modify`.
3. Clients → Create → **Desktop app**. Copie Client ID e Client secret.
4. Crie `~/Library/Application Support/dev.allmail.app/config.json`:
   ```json
   { "client_id": "xxx.apps.googleusercontent.com", "client_secret": "xxx" }
   ```
   (ou exporte `ALLMAIL_GOOGLE_CLIENT_ID` / `ALLMAIL_GOOGLE_CLIENT_SECRET`).

Em modo *Testing* o Google expira o refresh token após 7 dias; para uso contínuo é preciso publicar/verificar o app.

## Conectar com senha de app (sem OAuth)
Sem configurar o Google Cloud, é possível conectar uma conta Gmail por IMAP/SMTP:
1. Em **Adicionar conta**, escolha *Usar senha de app* e informe o email.
2. Siga a janela flutuante: ativar a verificação em duas etapas, abrir `myaccount.google.com/apppasswords`, criar a senha "AllMail" e clicar em *Copiar*.
3. O app detecta a senha na área de transferência (ou cole no campo do guia) e conecta a conta.

Limites: contas Google Workspace podem ter senhas de app bloqueadas pelo administrador, e contas com Proteção Avançada não as aceitam.

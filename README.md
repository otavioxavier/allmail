<p align="center"><img src="assets/icon.png" alt="AllMail" width="128" /></p>

<h1 align="center">AllMail</h1>

<p align="center">A minimal, local-first desktop email client that brings several Gmail accounts into one inbox.<br/>Built with Tauri 2, React and shadcn/ui.</p>

> **Status:** early (pre-1.0). The app targets **macOS** today (credentials live in the macOS Keychain). The interface is currently in Brazilian Portuguese.

## Download

Download the latest build from the [Releases page](https://github.com/otavioxavier/allmail/releases). Allmail is pre-1.0 and currently ships for Apple Silicon Macs only. The app is not notarized yet, so on first launch macOS may block it; see the install notes in the release.

## Features

- Several Gmail accounts in a single unified inbox, with a per-account label on each thread.
- Two ways to connect an account: Google OAuth (PKCE, loopback redirect) or a Gmail **app password** over IMAP/SMTP.
- Read threads, reply, forward and compose; archive, trash and mark read/unread.
- Unsubscribe from mailing lists using the `List-Unsubscribe` header (one-click when the sender supports it).
- Search and commands from a single command palette (`⌘K`); keyboard navigation with `J`/`K`.
- Untrusted HTML is sanitized and rendered in a sandboxed iframe with a strict CSP; loading remote images is a setting.
- Local inbox cache (IndexedDB) so the list appears quickly on launch.

## Privacy

There is no AllMail server. Mail goes directly between your computer and your mail provider.
Refresh tokens and app passwords are stored in the operating system keychain, never in files or in this repository. The maintainer's credentials are not shipped: you use your own.
The inbox cache (thread metadata and snippets) stays on your machine in the app's web storage.

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer
- [Rust](https://rustup.rs/) (stable; see `rust-version` in `src-tauri/Cargo.toml`)
- Tauri 2 system prerequisites for your OS: <https://v2.tauri.app/start/prerequisites/>
  - macOS: Xcode Command Line Tools (`xcode-select --install`)
  - Linux and Windows are not supported yet: keychain storage is only configured for macOS.

## Run from source

```sh
npm install
npm run tauri dev      # desktop app with hot reload
npm run build          # type-check and build the front-end
npm run tauri build    # production bundle (.app / .dmg)
npm run lint
```

For the Rust side: `cd src-tauri && cargo check && cargo clippy && cargo test`.

## Connect an account

You do not need any key from the maintainer. Pick one method.

### Option 1 — Gmail app password (no Google Cloud project)

1. Click **Add account** and choose the app-password option, then enter your address.
2. Follow the floating guide: enable 2-Step Verification, open <https://myaccount.google.com/apppasswords>, create a password named "AllMail" and copy it.
3. AllMail detects the password on the clipboard (or paste it into the guide) and signs in over IMAP/SMTP.

Limits: Google Workspace admins may block app passwords, and accounts with Advanced Protection do not accept them.

### Option 2 — Google OAuth with your own client

1. In Google Cloud Console, create a project and enable the **Gmail API**.
2. Google Auth Platform → Audience: *External*, mode *Testing*, add your Gmail addresses as *Test users*. Data access: add `https://www.googleapis.com/auth/gmail.modify`.
3. Clients → Create → **Desktop app**. Copy the client ID and secret.
4. Provide them locally, either as environment variables (see `.env.example`):
   ```sh
   export ALLMAIL_GOOGLE_CLIENT_ID="xxx.apps.googleusercontent.com"
   export ALLMAIL_GOOGLE_CLIENT_SECRET="xxx"
   ```
   or in `config.json` inside the app config directory (macOS: `~/Library/Application Support/dev.allmail.app/config.json`):
   ```json
   { "client_id": "xxx.apps.googleusercontent.com", "client_secret": "xxx" }
   ```

In *Testing* mode Google expires refresh tokens after 7 days; continuous use requires publishing and verifying your own OAuth app. Never commit these values.

## Code signing (macOS releases)

`src-tauri/tauri.conf.json` contains no signing identity, so local builds are ad-hoc signed. To sign with your own certificate set `APPLE_SIGNING_IDENTITY` when running `npm run tauri build`.

## Project structure

```
src/                React front-end (components, lib/api.ts = typed wrappers over Tauri commands)
src/components/     UI: thread list, reader, composer, settings, command palette, onboarding
src/lib/            API wrapper, inbox cache (IndexedDB), preferences
src-tauri/src/      Rust backend: auth.rs (OAuth + keychain), gmail.rs (Gmail REST), imap.rs (IMAP/SMTP), guide.rs
.github/            CI, issue and PR templates, Dependabot
```

## Roadmap

Honest and short; nothing here is promised.

- Linux and Windows support (needs a keychain backend per platform).
- Localization (the UI is currently Portuguese only).
- Automated front-end tests (there are none yet).
- Providers beyond Gmail.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Otavio Xavier

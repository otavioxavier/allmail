# Contributing to AllMail

Thanks for your interest! Bug reports, ideas and pull requests are welcome.

## Setup

Requirements: Node.js 20+, a stable Rust toolchain (see `rust-version` in `src-tauri/Cargo.toml`) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```sh
npm install
npm run tauri dev      # full desktop app
npm run dev            # front-end only in the browser (backend commands are unavailable)
```

## Before opening a pull request

```sh
npm run lint
npm run build
cd src-tauri && cargo check && cargo clippy && cargo test
```

- Keep changes focused; one topic per pull request.
- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`…).
- Never commit credentials, tokens, real email content or screenshots with real data. Use example data.
- Describe how you tested the change. UI changes: add a screenshot made with example data.

## Reporting bugs and security issues

Use the issue templates for bugs and feature requests. For vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

By contributing you agree that your contributions are licensed under the MIT License.

# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-11

First public release (pre-1.0, macOS).

### Added
- Unified inbox for several Gmail accounts, with a per-account label on each thread.
- Two ways to connect an account: Google OAuth (PKCE, using your own Google client) or a Gmail app password over IMAP/SMTP. Credentials are stored in the macOS Keychain.
- Read threads, reply, forward and compose; archive, trash and mark as read/unread.
- Unsubscribe from mailing lists through the `List-Unsubscribe` header.
- Search and commands from a single command palette (`⌘K`) and keyboard navigation (`J`/`K`).
- Sandboxed, sanitized rendering of HTML email, with a setting to load remote images.
- Local inbox cache so the list appears quickly on launch.
- Splash screen and layout skeleton while the app starts, with a fade-in once data arrives; honors `prefers-reduced-motion`.
- Account list and keychain status are cached locally (no passwords or tokens), so the inbox opens immediately and revalidates in the background.
- Development builds log the duration of each backend command.
- Open source project files: MIT license, README, security policy, code of conduct, contributing guide, issue and pull request templates, Dependabot and CI (lint and build on Linux; `cargo check`, `clippy` and tests on macOS).

### Fixed
- Email bodies are no longer cut off at the bottom: the reader now measures the real content height (including margins, positioned elements, late images and fonts).
- In the dark theme, emails without colors of their own follow the theme instead of showing a white box. Emails that define their own colors stay light on purpose.

### Security
- No credentials, signing identity or personal data are shipped in the source. Release builds strip symbols.

[0.1.0]: https://github.com/otavioxavier/allmail/releases/tag/v0.1.0

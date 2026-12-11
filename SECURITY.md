# Security Policy

AllMail handles email credentials, so security reports are taken seriously.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private vulnerability reporting: go to the repository's **Security** tab and choose **Report a vulnerability** (Security Advisories). Include what you found, how to reproduce it, and the impact you expect.

You can expect an acknowledgement as soon as the maintainer can review it. This is a small project maintained in spare time, so there is no guaranteed response time.

## Scope

Of particular interest: credential storage (OS keychain), OAuth/IMAP/SMTP handling, rendering of untrusted HTML email (sandboxed iframe, sanitization), and anything that could leak message content or account data.

## Supported versions

Only the latest commit on `main` is supported while the project is pre-1.0.

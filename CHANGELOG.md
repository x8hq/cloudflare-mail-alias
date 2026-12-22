# Changelog

## Unreleased

- The Firefox extension ID is now `mail-alias@x8hq`. Firefox sees it as a new
  extension: remove the old one, install the new one and sign in again. Deploy
  the Worker first, it knows the ID.
- The short name of the panel and the extension is "mail alias".

## 0.1.0 (2026-12-14)

First version: a ground-up rewrite of Mailflare with its own rules and design.

- Worker (TypeScript, Hono, D1, better-auth): aliases on your domains through
  Cloudflare Email Routing, reverse addresses to reply and write from an
  alias, loop protection, daily delivery summary and cleanup, accounts
  (password, magic link, passkey), admin token, API keys with addy.io and
  SimpleLogin endpoints for password managers.
- Panel (plain TypeScript, no framework): served by the Worker, installable
  as a PWA; also manages plain Email Routing rules with a Cloudflare token.
- Extension (Chromium and Firefox): popup, context menu, create button in
  email fields, account sign-in through the panel.

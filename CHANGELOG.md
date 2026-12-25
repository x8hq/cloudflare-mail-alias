# Changelog

## Unreleased

- Renamed variables. Add the new names in the dashboard before you deploy,
  then delete the old ones, which are no longer read:
  - `PUBLIC_SIGNUPS` is now `AUTH_PUBLIC_SIGNUPS`
  - `TRUSTED_ORIGINS` is now `AUTH_TRUSTED_ORIGINS`
  - `EXTENSION_IDS` is now `AUTH_EXTENSION_IDS`
  - `MAX_SENDS_PER_DAY` is now `MAX_DAILY_SENDS_PER_USER`
- Security: the extension's sign-in page checks where it returns to before it
  offers Allow or Deny. The panel now sends a Content-Security-Policy.
- Mail without a Message-ID gets one, so it is rewritten like other mail.
- `npm run deploy` stops when the schema can't be applied.
- The panel and the extension use a 4 px grid.
- The setup steps cover verifying inboxes in Cloudflare.
- The Firefox extension ID is now `mail-alias@x8hq`. Firefox sees it as a new
  extension: remove the old one, install the new one and sign in again. Deploy
  the Worker first, it knows the ID.
- The short name of the panel and the extension is "Mail Alias".
- Phones reach every page: the ones that don't fit the bottom tabs are under More.
- New icon, drawn on a 4-unit grid, with a favicon for light and dark and its
  own home screen icons.
- Labels, headings and email subjects are in title case.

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

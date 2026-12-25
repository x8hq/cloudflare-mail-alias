# cloudflare-mail-alias

Cloudflare Worker for self-hosted email aliases, with a web panel and browser
extension: every alias forwards to your real inbox, you reply and write from the
alias, and nobody sees your address. A
rewrite of [Mailflare](https://github.com/Curetix/mailflare) with its own rules
and design. Version 0.1.0.

It runs on Cloudflare (Workers, D1, Email Routing), not on our servers: the
mail path is Cloudflare's either way.

## Parts

| Folder | What it is |
| --- | --- |
| `apps/worker` | The Worker: incoming mail, the API, the daily timer; serves the panel |
| `apps/panel` | The panel (plain TypeScript), built into `apps/worker/app` |
| `apps/extension` | Browser extension for Chromium and Firefox, sharing the panel's code |

Two ways to keep aliases, chosen on the panel's sign-in page:

- **Worker**: the Worker is the catch-all of your domains. No alias limit,
  replies from the alias, counters, accounts for other people, API keys.
- **Email Routing**: each alias is a rule in your Cloudflare account, managed
  with an API token. Nothing else to run, but no replies from the alias and
  at most 200 rules per domain.

## Setup

Requirements: Node.js 22.12 or newer and a Cloudflare account with your
domain on it.

Install, check and test:

```sh
npm install
npm run check-types
npm test
```

Sign in to Cloudflare, then create the two secrets. Each `openssl` line prints
a value; paste it when `wrangler secret put` asks, and keep the ADMIN_TOKEN:
you type it in the panel.

```sh
npx -w apps/worker wrangler login
openssl rand -base64 32
npx -w apps/worker wrangler secret put ADMIN_TOKEN
openssl rand -base64 32
npx -w apps/worker wrangler secret put AUTH_SECRET
```

Build the panel and deploy. On the first deploy Cloudflare creates the
database, then the schema is applied; later deploys apply new schema files
first, then deploy:

```sh
npm run deploy
```

Then, in the Cloudflare dashboard, for each domain: Email > Email Routing >
Routing rules > Catch-all address: action "Send to a Worker", worker
`mail-alias`.

Also in the dashboard, add every inbox your aliases forward to under
[Destination addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/)
and confirm it with the link Cloudflare mails to it. This is separate from
the inboxes in the panel: Cloudflare only forwards mail to addresses it has
verified itself, so without it bounces, and mail that could not be rewritten,
don't arrive.

Replying to people, and mailing any other address Cloudflare hasn't verified,
needs Email Sending set up on the domain and the Workers Paid plan.

Open the Worker's URL, choose Worker > Admin token, add your domain under
Domains and your inbox under Inboxes, and create aliases.

### Settings

Set in the dashboard (Workers > mail-alias > Settings > Variables); deploys
keep them.

| Variable | Meaning |
| --- | --- |
| `AUTH_PUBLIC_SIGNUPS` | `true` lets anyone create an account |
| `ADMIN_EMAILS` | Comma-separated emails that become admins once confirmed |
| `MAIL_FROM` | Sender of account mail, e.g. `mail-alias <accounts@example.com>` |
| `AUTH_TRUSTED_ORIGINS` | Extra origins allowed to call `/api/auth` |
| `AUTH_EXTENSION_IDS` | Chromium IDs of your extension build (see below) |
| `MAX_ALIASES_PER_USER` | Aliases per account, default 100 |
| `MAX_DESTINATIONS_PER_USER` | Inboxes per account, default 5 |
| `MAX_DAILY_SENDS_PER_USER` | Messages an account may send per day, default 50 |

## Using it

- **Reply** to forwarded mail as usual: it goes out from the alias.
- **Write first** to `bob@shop.com` from `alias@example.com` by sending to
  `alias+bob=shop.com@example.com`. Accounts may only write to people who
  mailed the alias; admins and the admin token may write to anyone.
- **Password managers** (Bitwarden and others): make a key under API keys,
  then pick addy.io with server `https://<worker>/api/addy`, or SimpleLogin
  with `https://<worker>/api/simplelogin`.
- **Phone**: open the panel in Safari and add it to the home screen. Sharing a
  page to it opens "New alias" for that site.

## Extension

```sh
npm run build
```

Load `apps/extension/dist/chrome` as an unpacked extension (chrome://extensions,
developer mode), or `apps/extension/dist/firefox` in Firefox
(about:debugging). The zips next to them are for uploading. Account sign-in
from the extension only works for extension IDs the Worker knows: the Firefox
build's ID `mail-alias@x8hq` is built in; add your Chromium build's ID (shown on
chrome://extensions) to `AUTH_EXTENSION_IDS`.

## Development

Create `apps/worker/.dev.vars` with an `ADMIN_TOKEN=...` and an
`AUTH_SECRET=...` line (any values; the file stays out of git), then:

```sh
npm run dev
```

This builds the panel, applies the schema to a local database and serves
everything on http://localhost:8787.

Rules for working on the code are in [AGENTS.md](AGENTS.md).

## Credits

- [Mailflare](https://github.com/Curetix/mailflare) by Curetix (MIT), which this project is rewritten from.
- Fonts: Space Mono (SIL OFL 1.1), Font Awesome 6 Free Solid (SIL OFL 1.1).

## License

MIT, see [LICENSE](LICENSE). Fonts in `apps/panel/static/fonts` keep their
own licenses: Space Mono is SIL OFL 1.1; Font Awesome Free is SIL OFL 1.1 for the
font and CC BY 4.0 for the icons.

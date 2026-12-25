# AGENTS.md: rules for mail-alias

mail-alias is its own project, with its own repo and its own
version (start 0.1.0, bump with every release: `package.json` files,
`apps/worker/src/version.ts`, `CHANGELOG.md`). It is not part of any other project.

## Never guess

When unsure about a tool, version, flag, API or default, check the official
docs or search first and name the source. If that doesn't settle it, ask.
Don't decide for the owner; don't add anything that wasn't asked for.

## Stack

- TypeScript everywhere (the languages of the original stay).
- Worker: Hono, D1 with plain SQL (no ORM), better-auth (D1 directly),
  zod, tldts, random-words. Tests: vitest with `@cloudflare/vitest-plugin`
  in workerd.
- Panel and popup: plain DOM and TypeScript, bundled with esbuild. No
  framework, no CSS framework, no CDN.
- npm workspaces. Ask before adding any dependency; list new ones in your report.

## Layout: one file per layer

Every app splits its code by layer, and every function name carries its layer:

| Layer | File | What |
| --- | --- | --- |
| 1 | `routes.ts` (worker), `ui.ts` and `ui/` (panel) | HTTP routes, pages |
| 2 | `jobs.ts` (worker), `state.ts` (panel) | the logic a route, mail or timer asks for |
| 3 | `parsing.ts` | pure functions, no I/O |
| 4 | `tools.ts` | everything outside our code: crypto, Email Service, better-auth, Cloudflare API |
| 5 | `store.ts` | D1 (worker), device storage (panel) |

In the panel, `ui.ts` is the frame and picks the page, `ui/` has one file per
page, `ui/dom.ts` the controls they share and `ui/render.ts` the redraw.

The extension uses 7 (`background.ts` 70xxx, `content.ts` 71xxx). The panel's
own parsing helpers use 35xxx, so they never clash with the Worker's 30xxx
that the panel imports.

## Naming

- Functions: numbered snake_case, layer first: `_30022_generate_local_part`,
  `_50045_insert_alias`. Never PascalCase or camelCase for our own names.
- Types and variables: snake_case (`alias_full`, `api_key_row`). Library
  names stay as the library writes them.
- Tests: files `test/_LNNNN_<name>.ts`, test names `_LNNNN_<what_it_checks>`.
  Never a `test_` prefix. `test/_00000_helpers.ts` holds shared helpers.
- JSON API keys and SQL columns: snake_case. Times are Unix seconds in our
  tables; better-auth's tables keep ISO text (mapped to snake_case columns in
  `tools.ts`).
- The repo is cloudflare-mail-alias; everything in it is named mail-alias: Worker `mail-alias`, database `mail-alias`,
  storage keys `mail_alias_*`, header `X-Mail-Alias`, keys `ma_...`.

## Design

- The look: 4 px grid, square corners, dark gold, left sidebar on desktop,
  bottom tabs on phones, at most five, the rest of the pages under More. Sizes, gaps, padding and line heights are multiples
  of 4 px. Borders are 2 px and count as part of the padding:
  `calc(16px - var(--edge))`. Text is 12, 14, 16 or 20 px.
  Buttons with text are always 44 px high with 14 px text; only icon buttons
  in rows are 32 px. Colors only from the variables in
  `apps/panel/static/style.css`.
- The app icon is a bolt on a 64-unit grid, every point a multiple of 4, in
  `apps/panel/static/icon.svg`: gold on dark, reversed in dark mode. The PNG
  files are drawn from it; home screen icons fill the square. The iPhone one,
  `icon-home-180.png`, is dark on gold, so iOS shows a black bolt on dark in
  dark mode. The icon and the logo are the only rounded shapes. A new shape
  also goes into `.logo` in `style.css`.
- Space Mono is the only text font (400 and 700), self-hosted from
  `apps/panel/static/fonts`. No other font, no font CDN.
- Icons: Font Awesome 6 Free Solid, self-hosted, written only as escapes
  (`"\uf1fa"` in TypeScript, `"\f00c"` in CSS). The content script draws the
  same icons as SVG paths copied from the Font Awesome package.
- Labels, headings, buttons, chips and email subjects are in US English title
  case; short words (a, the, to, of, in, for, and, if) stay lower case unless
  first or last. Hints, errors and messages are sentences. The name shown to
  people is "Mail Alias".
- All source files are ASCII. Non-ASCII text is written as escapes.

## Database

Schema changes go into a new numbered file in `apps/worker/migrations`
(`0002_<what>.sql`), never by editing an applied one.

## Branches

`type/topic`, with the types of the commits, in lower case with hyphens, e.g.
`feat/alias-notes`. `main` is the only branch that stays.

## Before you finish

- `npm run check-types`, `npm test` and `npm run build` pass.
- Clean up: no temp files, `.wrangler/` state, logs, test databases or
  leftover builds you made.
- Commits: conventional commits with a scope, e.g.
  `feat(worker): add alias notes`, as x8hq
  <x8hq@users.noreply.github.com>. No Co-Authored-By or AI attribution lines.
- Pull request titles: written the same way as commits.

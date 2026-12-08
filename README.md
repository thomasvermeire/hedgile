# Hedgile

Hedgile helps metal trading teams run purchasing and sales contracts, call-offs, deliveries, lots, quality and hedging in one place, with market prices and master data behind them. Laimon, the built-in assistant, reads documents into drafts the user checks before anything is saved.

It is one **Cloudflare Worker** (`hedgileapp`): a **Hono** API under `/api` and a **React 19** single-page app (Vite, Tailwind CSS v4) deployed together, with **Neon Postgres** for data, **R2** for files and **LaimonID** for sign-in.

**Why TypeScript:** Hedgile is a web application (sign-in, menus, forms, tables), so one language across browser and server keeps the stack small. Strict TypeScript catches mistakes in quantities, prices and dates at compile time, and Zod checks the same rules at runtime wherever data enters the app. It runs on Cloudflare Workers, which run JavaScript/TypeScript natively; nothing in the product needs Python.

## Features

- **Organisations and sign-in**: sign in with LaimonID (verified email only); each organisation's data is isolated; users are `admin` or `user`; seed organisation Hedgile; admins invite people by email and role, and the invitation is claimed at their first sign-in; the first admin comes from one setting (`BOOTSTRAP_ADMIN_EMAIL`).
- **Menu**: Market Data, Process (Purchasing, Sales, Quality, Hedging), Master Data and Settings in the spec's order; locked entries show a lock and open nothing; Metals lists one entry per active metal reference.
- **Shared UI kit**: type-ahead dropdowns that match any part of the value, card lists with plus (create) and pencil (edit), locks, light red backtrading rows, KNOWN / LAST KNOWN badges.
- **Plants and storage locations**: each company has plants (internal number, code, description, address) with storage locations, edited at Master Data > Companies > Plants; Hedgile Limited starts with one plant and one location, selectable by goods receipts (`GET /api/plants/storage-location-options`).
- **Master data**: companies (one full-width card each with Identity, Address and Accounting groups, a Fixed base currency and a Default reporting currency) and materials, created and edited per organisation. A material carries its internal number, product family, subgroup, any number of payable metals, its typical analysis (stage TA, per element on wet NWW or dry NDW weight) and replenishment fields (min stock, lead time, min re-order); a contract item defaults its quality from the TA. Dangerous goods stays locked.
- **Vendors and customers**: business partners with a stable id and a readable number (V000001, C000001), address and contact, shown as cards with pencil and plus icons; contracts pick them by role.
- **Currencies**: one base currency for the organisation (locked); Settings > Currencies shows a card per legal entity with its locked base currency and its reporting currency (pencil, chosen from the ISO list, default = base currency), kept in sync with Master Data > Companies.
- **Settings**: organisation name, base currency and test mode; invite members by email and role, change their role, remove them (an organisation keeps at least one admin).
- **Publication calendars**: Settings > Calendars shows one card per metal source: seven weekday toggle buttons (a click saves at once, with provenance and a Recent changes entry) beside a compact holiday list with an add row (admins edit them; seeded from the Excel quote table) and counts the publishing days between two dates; `publicationDays` in `src/calendars/` is what the hedging line split calls.
- **Documents through Claude**: Claude > New document takes a PDF once (drop or browse, PDF up to 10 MB); in claude.ai, with the connector on, "Read document <reference> in Hedgile and draft it" makes Claude fetch it (`list_documents`, `get_document`), read it and fill the draft (`list_document_kinds`, `create_document_draft`), recorded under your name via Claude. A PDF attached in the chat instead is attached on the draft page. You check the values and the proposed links, then confirm; confirming needs the PDF. No Anthropic key needed.
- **My account**: your profile from LaimonID (name, email, organisation, role) and sign out.
- **Posting dates**: every transaction keeps a system date and a posting date; the posting date defaults to today, backdated postings are flagged, and future dates are refused unless an admin turns on test mode in Settings (shown as a badge in the top bar).
- **Laimon panel**: on every page; chat, or drop a PDF to get a draft with a confidence per field, edit it, and save only after confirming. The PDF is attached to the record created, and the extraction is in the audit trail.
- **Laimon partner matching**: the vendor or customer named on a document is matched to master data (Glencore to V000001, Traxys to C000001) or proposed as a new partner; nothing is created until you confirm. Laimon also reads purchase contracts, proforma and final invoices, and certificates of inspection and analysis.
- **Sales contract drafting** (Laimon): from the panel, "Draft a sales contract" opens a chat where you tell Laimon the deal; it fills the essentials (customer, material, quantity and tolerance, payable %, QP rules, charges, delivery date) and asks only for what is missing. The customer is matched to master data (Traxys to C000001). The Hedgile template turns the essentials into clauses you edit in place (your wording survives later updates), and "Generate PDF" saves a Hedgile-branded PDF named after the contract number (for example S118360) as an attachment, flagging a backdated posting date. The contracts module attaches it to the sales contract with `attachDraftPdfToContract`.
- **Assisted linking and confirming Laimon drafts**: from the references printed on a document (their contract number such as P118317, their own reference, the client, the inspection number, the provisional invoice a final invoice names) Laimon proposes the contract, delivery and provisional invoice with its reasons, or asks and lists the open contracts and deliveries (`GET /api/laimon/drafts/:id/links`). Confirming a draft (`POST /api/laimon/drafts/:id/confirm`) creates the contract, the provisional or final invoice, or the inspection lot, analyses and certificates, attaches the PDF and records what Laimon read, what you changed and where it was linked in the audit trail. A final invoice can be tied to the provisional invoice it settles, and only that payment is deducted.
- **Provenance**: every stored or calculated figure records its trigger (market, quantity, quality, pricing conditions, manual), automatic or manual, who and when, plus the formula with its actual inputs; click a figure (`ProvenanceValue`) to see "Why this value". Read it at `GET /api/provenance`.
- **Books**: Settings > Books shows the active metals as periodic-table cards, each with a base UoM, a base currency and its active/inactive periods (activation starts today and runs indefinitely; a period that has ended cannot change status); the pencil opens a pop-up periodic table where you select metals (a click only selects), review the consequences and tick "I understand" before "Confirm activation" creates the book metals (non-metals and active metals cannot be selected). Admins only; changes are audited.
- **Markets**: Settings > Markets lists the book metals and extra market-only metals (another colour); admins add market-only metals, rename metals and delete them (refused with the reason when it is a book metal or has active references), and give each metal references with a publisher and a source (Manual, Upload or Connection). Seeded: LME Nickel Cash Settlement and Metal Bulletin Low Grade Low (MBLL).
- **Locked settings**: Settings > Connections (ERP, market and logistics connections with direction and purpose, all inactive), Ledgers and Valuation & result recognition show locks and what will come (Connections groups its flows in columns Into Hedgile, Both ways and From Hedgile under a "Coming later" badge; the Settings menu lists the locked sections under "Coming later"); the valuation page lists each legal entity's stock valuation method read-only.
- **Quality stages**: Settings > Quality stages shows a precedence card (the active stages in order, "Final if present, else Provisional, else Typical"), the active stages, and the locked ones (LA, EX, VA, UA, IS) in an "Available later" list without buttons; admins can add stages (two-letter code), edit them and activate or deactivate unlocked ones.
- **Parameters** (Settings): the three-way-match tolerance in % (default 5%) and the goods receipt deviation threshold in % (default 10%), changed by admins only with each change logged (who, when, old and new value) and shown as history; the match reads the current value each time it runs.
- **Deploy**: every push to `main` deploys to production (other branches are not deployed); `pnpm db:migrate` applies new migrations to Neon and `pnpm db:reset` puts the demo organisation back to its start state.
- **Reset demo data** (Settings > General, admins only): returns the organisation to the demo start state (master data and settings as seeded, prices up to 31/12/2018, no transactions, drafts, runs or attachments, test mode off) after a confirmation that lists what is removed and what is kept (users, members, audit trail); the reset is recorded in the audit trail. `pnpm db:reset` runs the same reset.
- **Versions**: the app shows its version and build commit at the bottom of the menu; `/releases` lists each release with the stories, bugs and improvements that changed since the previous one.
- **Units**: kg, lb and mt conversions with exact decimal arithmetic (1 kg = 2.20462262 lb); values round to 2 decimals and quantities to 5 (half up) only at the end of a calculation. Admins edit the factors (kg is the fixed base), add units and set the decimals and tie rule in Settings > Units of measure; each change is logged in Recent changes, and the converter and lot weights use the saved settings.
- **Metal prices** (Market Data > Metals > a reference): an SVG price chart that opens on the last 3 months (presets 1M, 3M, 6M, 1Y, all, or drag it), a newest-first price table (lower than the previous price red, higher green, equal black; click a price for why), the source and last update top right (an upload's file name links to the file), a row to type the next price for the next open date of the reference's calendar, monthly averages, and CSV download and upload in the layout of the Excel Metal Quote Table, per reference or all references in one file (dates outside the calendar are refused and listed; an existing price is never overwritten, a different one in the file is listed as a conflict). Prices are stored in USD/kg and shown in the reference's unit (Settings > Markets). The demo starts with the Excel prices from 01/11/2018 to 31/12/2018; the rest of the workbook's quotes (02/01 to 30/09/2019, none in October) are ready to upload in `demo/metal-quote-table-2019.csv` (nickel USD/t, cobalt USD/lb rounded to 4 decimals); `priceOn` in `src/prices/` returns a price as KNOWN or LAST KNOWN for the hedging engine.
- **Units**: kg, lb and mt conversions with exact decimal arithmetic (1 kg = 2.20462262 lb); values round to 2 decimals and quantities to 5 only at the end of a calculation; a live converter on Settings > Units.
- **Metal prices** (Market Data > Metals > a reference): an SVG price chart that opens on the last 3 months (presets 1M, 3M, 6M, 1Y, all, or drag it), a newest-first price table (lower than the previous price red, higher green, equal black; click a price for why), the source and last update top right (an upload's file name links to the file), a row to type the next price for the next open date of the reference's calendar, monthly averages, and CSV download and upload in the layout of the Excel Metal Quote Table, per reference or all references in one file (dates outside the calendar are refused and listed; an existing price is never overwritten, a different one in the file is listed as a conflict). Prices are stored in USD/kg and shown in the reference's unit (Settings > Markets). The demo starts with the Excel prices from 01/11/2018 to 31/12/2018; `priceOn` in `src/prices/` returns a price as KNOWN or LAST KNOWN for the hedging engine. A newly entered or uploaded price more than the threshold (Settings > Parameters, 10% by default) from the previous one is flagged with Laimon's explanation (Hedgile's own text without Laimon) and left out of valuation until it is accepted or corrected in the price table.
- **Contracts and process objects** (Process menu): purchase and sales contracts with items, pricing conditions (metal reference, QP rule, payable %) and generated pricing lines; call-offs, deliveries and lots with weights rolled up to delivery and contract; inspection lots, analyses per stage (active quality FA, else PA, else TA) and certificates; provisional and final invoices read from the contract (the Invoices menu stays locked); PDFs attached to contracts, deliveries, analyses and invoices and shown in a viewer; a contract overview page with eight tabs where every figure opens its provenance.
- **Metal pricing and hedging lines**: saving a contract (or booking a lot) splits each pricing condition's final QP into one hedging line per publication day (quantities add up exactly, cumulative rounding), each KNOWN or LAST KNOWN from the price table; the pricing line shows the average of its hedging lines. Provisional QPs are priced for the provisional invoice and never stored. KNOWN lines are frozen by the database: a change adds a negative reversal line and a new line. Lines entered after their QP started are flagged backtrading (light red). Engine tests reproduce the workbook (P118317 / S118360). The contract-page tables are a later story.
- **Valuation run** (Process > Hedging > Valuation Run): start a revaluation on any date (today, past or future, optionally for one or more metals, a period of quote days or one contract); it runs in the background with a progress bar and is saved as a simulation (date, scope, valuation method, who started it). Only what is posted on or before the run date counts; each hedging line is classified per lot as delivered or not and fixed or not (a published quote on or before the run date) and valued at its price or at the closing rate (last known quote on the run date). KNOWN lines keep their frozen price unless the run re-prices them.
- **Metal Report** (Process > Hedging > Reporting): for the selected valuation run (the latest by default), one table per metal in the layout of the Excel model: starting inventory, purchases, sales, strategic inventory, ending inventory, commitments, commitments balance, open positions, short and long, each with volume (kg metal), total value (USD) and unit price (USD/kg metal). Select a figure to see why it is what it is (the formula and its inputs). The report is the run as it was: later price changes do not move it. Under the table of each metal a graph shows purchases and sales as stacked bars (current & fixed, commitments, short and long position), following the selected run. Every line-based figure has a Lines button that opens the contracts, lots and hedging lines behind it (linked to the contract, lot and pricing line) and states that they add up to the figure; figures worked out from other rows say which rows. An automated test reconciles the report with the Excel model at 05/05/2019 field by field (`src/valuation/reconcile.server.test.ts`, part of `pnpm test` and so of CI).
- **Run valuation after a price** (Market Data > Metals > a reference): after a price is saved the page offers "Run valuation on <date>", which starts a valuation run with the date of that price as run date (or opens the Valuation Run page with that date filled in, to choose the scope first). A run only counts what is posted on or before its run date, so the offer warns when the price's posting date is later.
- **Compare runs** (Process > Hedging > Valuation Run > Compare two runs): pick two finished runs to see which hedging lines went from LAST KNOWN to KNOWN between them (with the old and the new price) and, per metal, how the exposure moved (open positions and net short / long, kg and USD, second run minus first). It compares what the runs saved, so it never changes afterwards.
- **Metal pricing and hedging lines**: saving a contract (or booking a lot) splits each pricing condition's final QP into one hedging line per publication day (quantities add up exactly, cumulative rounding), each KNOWN or LAST KNOWN from the price table; the pricing line shows the average of its hedging lines. Provisional QPs are priced for the provisional invoice and never stored. KNOWN lines are frozen by the database: a change adds a negative reversal line and a new line. Lines entered after their QP started are flagged backtrading (light red). Engine tests reproduce the workbook (P118317 / S118360). The contract page's Pricing lines and Hedging lines tabs, and Process > Hedging > Hedging Lines (filters: metal, QP month, contract, KNOWN / LAST KNOWN, backtrading; reversal pairs grouped), show them in the hackathon brief's columns; the page's addresses are stable (`/process/hedging?pricingLine=<id>`, `?contract=<id>`, `?metal=Nickel`, `?qp=2019-01`, `?status=KNOWN`, `?backtrading=yes`).
- **Checks** (contract overview): each lot's analysis against the contract's quality min and max per element, out-of-spec values highlighted (Quality tab; set the limits when editing the contract); each goods receipt against the call-off's product quantity and the contract's metal quantities, with Laimon flagging deviations above ±10% and explaining them (Deliveries tab; threshold in Settings > Parameters); and a three-way match per provisional or final invoice, side by side with the contract, delivery and quality, with the system's own recalculation (provisional QP prices, FA quality) and each field's deviation in %, highlighted above the tolerance in Settings (Invoices tab).
- **Strategic inventory** (Process > Hedging > Strategic Inventory): pick a company and a metal to list the purchased lots that are final in quantity (final analysis) and in price (every hedging line KNOWN) and not yet strategic, cheapest first. Select lots to see their total volume (kg of metal) and value; the page states that the auditor must approve and booking needs that acknowledged. Laimon can draft the auditor memo from the whole purchase-to-sale pipeline of the metal for the company (Hedgile works out the figures, Laimon only writes; without Laimon a template stands); you edit it and it is stored with the build-up. Booking records the build-up with its posting date, provenance and audit row, and the Metal Report shows it in its Build-up and ending Strategic Inventory rows while those lots leave the current (hedged) stock.
- **Settings > Access** (admins only; a member gets 403 on its API and does not see the entry): the people of the organisation who signed in with LaimonID, how they got access ("Invitation" or "Configured admin (BOOTSTRAP_ADMIN_EMAIL)"), their role and when they were last seen (recorded by the server at most every 5 minutes); named members who have not signed in yet are listed underneath. Admins can Make admin / Make member and Disable / Enable people; a change applies on the person's next request. Guards: the admin set in configuration shows "set in configuration" and cannot be changed, the last admin cannot be demoted or disabled, nobody can disable themselves, and someone in several organisations can only be disabled by an admin of all of them. A disabled person is refused on their next request (the check is in `requireTenant`, shared with the future Claude connector), cannot sign in again, and keeps their records.
- **Settings > Recent changes** (admins only): every role and access change (invitations, role changes, removals, disable / enable) and every change to an admin-only setting (parameters such as the three-way-match tolerance, test mode, organisation, reporting currency), newest first, with who, when, and the value before and after. It reads `audit_log`, which only grows: the API has no way to edit or delete it and the database refuses updates, deletes and truncates (migration `0015_access.sql`).
- **Value snapshots** (API `GET /api/snapshots/contracts/:id`): on every contract event (contracting, goods receipt, quality update, provisional invoice, market update, final invoice) the contract value is stored split into metal and non-metal with its inputs and provenance; the change between two snapshots is attributed one driver at a time (quantity, quality, market price, pricing conditions) and adds up exactly. The waterfall page is the Waterfall tab of the contract overview.
- **Data architecture** (Settings > Data architecture): an SVG diagram of every entity, drawn from the database migrations so it stays current, with its 1:n, 1:1 and n:m links, the external sources (ERP, market feeds, inspectors, LaimonID, Laimon) and which system is master for what (master entities solid, slave entities dashed); select an entity for its columns and links.
- **Claude page and help**: the menu entry Claude shows the connector address (`<host>/mcp`) with a copy button, a Switched on / Not configured badge (`GET /api/claude/status`), the setup steps for claude.ai, two copyable starter prompts (the second shows your own name) and the reconnect hint. The '?' button in the top bar lists the help topics. Page, menu and the `get_help` tool all read one source, `src/help/help.ts`.
- **Integrations** (Settings > Integrations, admins only): whether the Claude connector, the LaimonID web client, document storage (probed live on every page load), email (not configured: messages are only logged) and the Anthropic key are set or working. Secrets are never shown, only whether they are set.
- **Guided tours**: the '?' menu lists tours (Connect Claude walks the Claude page step by step, Settings points at the Settings sections), taken from the walkthrough steps of the help source; a tick shows the tours done on this browser.
- **Health check**: `GET /health` reports whether the Worker and its database are up.
- **Claude connector** (`/mcp`): a remote MCP server (streamable HTTP, JSON-RPC 2.0) with LaimonID sign-in. In claude.ai: Settings > Connectors > Add custom connector, URL `https://<host>/mcp`, Advanced: client id `cli_01m9aze6vrn849xzfdd6fx2xab` and the secret from the Laimon console, then Connect and sign in with LaimonID (the LaimonID app must allow the redirect `https://claude.ai/api/mcp/auth_callback`). Claude then acts as that person, in their organisation and with their role: no service user and no AI key. A request without a valid LaimonID token for the connector (or with a token for another audience) is refused with 401 and the discovery address, an expired token makes claude.ai ask for a LaimonID prompt again, and a disabled person or one without an organisation is refused on the next call. Discovery: `/.well-known/oauth-protected-resource`.
- **Claude read tools**: through the connector Claude can read, in the caller's own organisation and with every record carrying a `url` a person can open: `whoami`, `get_settings` (book metals, units of measure and rounding, tolerances), `list_companies`, `list_materials`, `list_partners` (vendors and customers), `get_prices` (Ni, Co or any metal on a date: KNOWN or LAST_KNOWN, in the reference's unit and USD/kg, null when unknown), `list_contracts` (filters: side, open, number, partner, material), `get_contract` (items, call-offs, deliveries, lots, analyses, invoices, active quality), `search`, `list_process_objects`, `list_valuation_runs` and `get_metal_report` (default: the latest finished run). Lists are paged with `limit` / `cursor`; unknown figures are null, never 0.
- **Claude write tools**: through the connector Claude can add under the user's own name and role, with exactly the screens' validation, posting dates, provenance and audit: `create_partner` / `update_partner` (vendors and customers), `create_material` / `update_material`, `create_company` / `update_company`, `add_price` (a manual metal price), `create_contract`, `create_call_off`, `create_delivery`, `create_lot`, `create_analysis`, `start_valuation_run` (same as the button) and `set_parameter` (admins only; a member gets an error). Claude has no delete, archive, disable, role or export tool. What Claude enters shows the user's name in its provenance ("Why this value"), with the input "Entered via Claude", and its audit rows carry `via: claude`.

## Install, run, test, build

Requires Node 22 (see `.nvmrc`) and pnpm 9.

Create a Neon Postgres database (any region; use the **pooled** connection string), then:

```bash
pnpm install
cp .env.example .dev.vars             # then fill in the values (see below), DATABASE_URL first
pnpm db:migrate                       # apply migrations/ to the Neon database
pnpm db:reset                         # load the demo start state (migrates first)
pnpm dev                              # http://localhost:5173
```

| Command           | What it does                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `pnpm dev`        | Vite dev server with the Cloudflare plugin: the Worker and the SPA in the Workers runtime |
| `pnpm lint`       | ESLint                                                                                    |
| `pnpm typecheck`  | `tsc`                                                                                     |
| `pnpm test`       | Vitest: unit tests, component tests, API tests on PGlite and the end-to-end main flow     |
| `pnpm build`      | Production build into `dist/` (SPA in `dist/client`, Worker in `dist/hedgileapp`)         |
| `pnpm preview`    | Serve the production build locally                                                        |
| `pnpm cf-typegen` | Regenerate `worker-configuration.d.ts` after changing `wrangler.jsonc`                    |
| `pnpm db:migrate` | Apply pending `migrations/` to the database in `DATABASE_URL` (env or `.dev.vars`)        |
| `pnpm db:reset`   | `db:migrate`, then reset the demo organisation to the start state (`db/reset-demo.sql`)   |

Tests need no database: they run the real migrations on PGlite in memory.

Signing in uses the Hedgile LaimonID pool (`https://hedgile.laimonid.dev`) and its "Hedgile" web app, whose values are in `wrangler.jsonc` and `.env.example`; `http://localhost:5173/auth/callback` is registered for local sign-in. The first sign-in with `BOOTSTRAP_ADMIN_EMAIL` (a verified email) makes that person admin of Hedgile. Without the LaimonID settings, `/auth/login` answers "Sign-in is not configured yet".

## Settings

Plain settings are `vars` in `wrangler.jsonc`; secrets are set in the Cloudflare dashboard (Worker **hedgileapp** > Settings > Variables and Secrets) or with `pnpm exec wrangler secret put NAME`. Locally, all of them go in `.dev.vars` (git-ignored; template with safe example values in `.env.example`). They are checked on the first request; a missing or invalid one makes the API answer 503 naming it.

| Setting                         | Kind   | Description                                                                                                               |
| ------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENV`                       | var    | `development`, `test` or `production` (default `production`; production uses secure cookies)                              |
| `LOG_LEVEL`                     | var    | `error`, `warn`, `info` (default), `debug` or `trace`                                                                     |
| `DATABASE_URL`                  | secret | Neon Postgres connection string (pooled host), `postgresql://...`                                                         |
| `SESSION_SECRET`                | secret | Signs session cookies; at least 32 random characters (`openssl rand -hex 32`)                                             |
| `LAIMON_ID_ISSUER`              | var    | LaimonID issuer URL: `https://hedgile.laimonid.dev` (the Hedgile pool)                                                    |
| `LAIMON_ID_CONNECTOR_CLIENT_ID` | var    | Client id of the "Claude connector" app in the same pool (optional); with the issuer it switches the connector badge on   |
| `LAIMON_ID_CONNECTOR_AUDIENCE`  | var    | Expected `aud` of connector tokens; optional, defaults to the connector client id (`<origin>/mcp` is always accepted too) |
| `LAIMON_ID_CLIENT_ID`           | var    | LaimonID client id of the "Hedgile" web app (public client, no secret)                                                    |
| `LAIMON_ID_AUDIENCE`            | var    | Expected id token audience; optional, defaults to the client id                                                           |
| `BOOTSTRAP_ADMIN_EMAIL`         | secret | The first admin's email; their first sign-in (verified email) creates them as admin of Hedgile; remove it afterwards      |
| `ANTHROPIC_API_KEY`             | secret | Claude API key for Laimon; leave unset to switch Laimon off                                                               |
| `LAIMON_MODEL`                  | var    | Claude model Laimon uses (default `claude-opus-5-5`)                                                                      |

The three `LAIMON_ID_*` values go in `wrangler.jsonc` `vars` once Laimonade activates the pool. Without them sign-in is unavailable.

## Deploy

Cloudflare Workers Builds deploys the Worker **hedgileapp** from this repository.

One-time setup:

1. **Neon**: create a project and database `hedgile`, copy the **pooled** connection string, and run `pnpm db:migrate` against it (with `DATABASE_URL` exported or in `.dev.vars`). Run it again whenever a change adds a migration, before or when that change deploys; the Cloudflare build does not run migrations.
2. **R2 > Create bucket** in the Cloudflare dashboard: name it `hedgile-attachments`.
3. **Workers & Pages > hedgileapp > Settings > Builds**: connect `thomasvermeire/hedgile` with
   - production branch: `main`
   - build command: `pnpm run build`
   - deploy command: `pnpm exec wrangler deploy`
   - builds for non-production branches: **off** (other branches are not deployed)
4. **Settings > Variables and Secrets**: add `DATABASE_URL`, `SESSION_SECRET`, `BOOTSTRAP_ADMIN_EMAIL` and (for Laimon) `ANTHROPIC_API_KEY` as **secrets**. Plain variables set in the dashboard are overwritten by the next deploy; secrets are kept.
5. **LaimonID**: `LAIMON_ID_ISSUER` and `LAIMON_ID_CLIENT_ID` are `vars` in `wrangler.jsonc` (set `LAIMON_ID_AUDIENCE` only if it differs from the client id). In the Laimon console (User pools > Hedgile > Apps > Hedgile, a web app), the redirect URIs must include `https://<host>/auth/callback` for every address Hedgile is opened at; post-logout goes to `https://<host>/auth/signed-out`.
6. Sign in with the bootstrap email, then remove `BOOTSTRAP_ADMIN_EMAIL`: the account now exists; further people are invited under Settings.

After that, a merge to `main` is live in a few minutes. Only `main` is deployed; check other branches locally with `pnpm dev`.

## Cutting a release

1. Add an entry at the top of `src/versioning/releases.ts` (version, date, and the done stories, bugs and improvements from Laimonade since the previous release).
2. Bump `version` in `package.json` to match.
3. Merge to `main`. The build injects the version and commit shown in the app.

## Project structure

```
workers/app.ts          Worker entry (hands requests to the Hono app)
wrangler.jsonc          Worker name, assets, R2 binding, vars
index.html              SPA entry (built by Vite)
migrations/             Postgres schema (0001_init.sql)
db/reset-demo.sql       Demo start state
scripts/migrate.ts      Applies migrations to Neon
src/server/             Hono app, tenant guard, health
src/api/                One Hono sub-app per area under /api
src/web/                SPA entry, router, API client
src/routes/             One client route module per page
src/auth/               LaimonID sign-in, /auth routes, session cookies
src/tenancy/            Organisations, memberships, roles, sign-in rules
src/db/                 Database client, ids, audit trail
src/navigation/         Menu and icons
src/ui/                 Shared UI kit
src/master-data/        Companies, materials, attachments
src/settings/           Organisation settings and members
src/posting/            System and posting dates, test mode
src/laimon/             Laimon panel, Claude calls, drafts, confirming drafts (confirm.server.ts)
src/linking/            Assisted linking of documents to contract, delivery and provisional invoice
src/integrations/       Settings > Integrations status (storage probe)
src/help/               The help source (help.ts), the '?' menu and guided tours
src/versioning/         App version and the release list
src/config/env.ts       Settings validation
src/utils/              Logger, validation, form helpers
src/test/               Test doubles (PGlite, fake LaimonID) and the main-flow test
```

See `AGENTS.md` for the conventions every change follows.

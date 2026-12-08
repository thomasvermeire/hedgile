# AGENTS.md

How to work in this repository — for coding agents, and for people too.

<!-- laimonade:standards:begin v1 -->
<!-- Laimonade keeps this section: any change to it is replaced on the next coding run. Write project notes under "This project" below. -->
## Laimonade standards

Every change in this repository follows these rules. Where anything else in this file disagrees, these win.

### Commands
Node (package.json at the root):
- Install: `pnpm install` — pnpm-lock.yaml stays committed; never add another package manager's lockfile
- Lint: `pnpm run lint`
- Type check: `pnpm run typecheck`
- Test: `pnpm test`
- Build: `pnpm run build`, when package.json has a `build` script

Python (pyproject.toml or requirements.txt, no package.json):
- Install: `pip install -r requirements.txt -r requirements-dev.txt`, or `pip install -e ".[dev]"` with a pyproject.toml
- Lint: `ruff check .`
- Type check: `mypy .`
- Test: `pytest`

CI (`.github/workflows/ci.yml`) runs these on every push and pull request. Run them yourself before you finish: a change that fails one is not done.

### Code
- TypeScript in strict mode, with no `any` and no `@ts-ignore` — or, in Python, type hints on every function and mypy passing.
- Code lives under `src/`, grouped by feature; each unit test sits next to the code it tests.
- Validate input where it enters the app (API routes, forms, queues), and handle and log errors one consistent way.
- Configuration comes from environment variables, validated when the app starts and listed with safe example values in `.env.example`.
- Follow the conventions already in the code; keep each change to what its task asks.

### Tests
- Every change adds or updates the tests for what it changes; a bug fix starts with a test that fails without it.
- At least one test runs the main user flow end to end. Keep it passing.
- Never skip, delete or weaken a test, a lint rule or a type check to make a command pass.

### Docs
- README.md: keep the Features section current — one short entry per feature — and keep the install, run and test steps and the environment variables true.
- AGENTS.md: when a change adds a decision, a domain term or a gotcha, or changes the stack or the folder layout, update "This project" below. Most changes need no edit here.

### Never
- Edit, move or delete `.github/workflows/ci.yml`: Laimonade maintains it.
- Commit a secret, a credential or a `.env` file.
- Add a dependency the change does not need.
<!-- laimonade:standards:end -->

## This project

<!-- Kept current by every change that makes it untrue. Short and specific. -->

### Stack
- One Cloudflare Worker (`hedgileapp`) serves everything: a Hono app (`src/server/app.ts`, `createApp(deps)`) answers `/api/*`, `/auth/*`, `/health` and `/attachments/*`; everything else is the React 19 single-page app built by Vite (`index.html`, `src/web/main.tsx`) and served as static assets (SPA fallback, `run_worker_first` for the API paths). Built with Vite 8, `@cloudflare/vite-plugin` and Tailwind CSS v4 (`@tailwindcss/vite`; `src/styles/app.css` imports the theme and utilities only, no preflight, so the existing design is unchanged).
- Data: Neon Postgres through `@neondatabase/serverless` (`src/db/client.ts`: the `Db` interface with `query`, `first`, `execute` and atomic `batch`), secret `DATABASE_URL`. Files: R2 bound as `ATTACHMENTS` in `wrangler.jsonc`.
- Sign-in: LaimonID (OpenID Connect, authorization code + PKCE, public client; `src/auth/laimon-id.ts`), settings `LAIMON_ID_ISSUER`, `LAIMON_ID_CLIENT_ID`, `LAIMON_ID_AUDIENCE` (defaults to the client id); signed cookie session (`src/auth/session.ts`, HMAC, 30 days). Pool `https://hedgile.laimonid.dev`, web app "Hedgile" (client id in `wrangler.jsonc` vars); every address Hedgile runs at needs `https://<host>/auth/callback` registered in the Laimon console. Without the settings, `/auth/login` answers 503 "Sign-in is not configured yet".
- Laimon: Claude API (`@anthropic-ai/sdk`, model in `LAIMON_MODEL`, server-side refusal fallback on).
- TypeScript strict, Zod 4 for every input, Vitest 5 (+ Testing Library/jsdom for components, PGlite for the database), ESLint 9 + typescript-eslint, Prettier, pnpm 9, Node 22.

### Layout
- `workers/app.ts` — the Worker entry; hands requests to the Hono app.
- `src/server/` — the Hono app (`app.ts`, `createApp(deps)` with injectable database, fetch and clock), `requireTenant` (`tenant.ts`, the guard behind every `/api/*` and `/attachments/*` route), `health.ts`, `validate.ts`, `http.ts`, `types.ts`.
- `src/api/<area>.ts` — one Hono sub-app per area under `/api` (thin: check input with Zod, call a feature module, return JSON), each with its test.
- `src/web/` — the browser side: `main.tsx`, `router.tsx` (the URL map; React Router in data mode with lazy route modules), `root.tsx`, `api.ts` (calls `/api` from the browser).
- `src/routes/*.tsx` — client route modules, one per page, with client loaders/actions that call the API through `src/web/api.ts`. They never import `*.server.ts`.
- `scripts/migrate.ts` — applies `migrations/` to Neon (`pnpm db:migrate`, `pnpm db:reset`).
- Feature folders, each with its tests next to it:
  - `src/auth/` — LaimonID sign-in (`laimon-id.ts`: discovery, PKCE, id token check), the `/auth/*` routes (`auth.routes.ts`: login, callback, logout) and signed session cookies (`session.ts`).
  - `src/tenancy/` — organisations, memberships, roles, `signInWithLaimonId` (`sign-in.server.ts`: user by issuer + subject, invitations, bootstrap admin).
  - `src/navigation/` — the menu (spec order, locked entries) and its icons.
  - `src/ui/` — shared UI kit: `Combobox`, `CardList`, `Lock`, `KnownBadge`, `rowClassName`, `Field`.
  - `src/units/` — pure unit conversion (kg, lb, mt) and exact decimal arithmetic with rounding; the Units settings page.
  - `src/currencies/` — the ISO currency list (`currencies.ts`, browser-safe), the reporting-currency write (`currencies.server.ts`) and the Settings > Currencies cards.
  - `src/quality/` — quality stages (Settings > Quality stages): data access, `activeQualityStages(tenant)` for later quality modules, status badge.
  - `src/master-data/`, `src/settings/` — the first screens' data access.
  - `src/master-data/plants*.ts` + `src/api/plants.ts` + `src/routes/master-data.plants.tsx` — plants and storage locations per company (tenant-scoped, audited; `listStorageLocationOptions` is what goods receipts select from; the page is linked from the Companies page, not the menu).
  - `src/partners/` — vendors and customers (`business_partners`, one table, `role` vendor/customer): `listPartners(tenant, {role})`, `getPartner`, `pickPartner(tenant, id, role)` (what contracts use), create/update; API `src/api/partners.ts`; pages `src/routes/master-data.vendors.tsx` / `.customers.tsx`.
  - `src/books/` — Settings > Books: book metals and their periods (`books.server.ts`), pure period rules (`periods.ts`), the periodic table data (`elements.ts`) and picker, UoM/currency lists (`lists.ts`).
  - `src/posting/` — system date / posting date rules (`postingDateSchema`, `isBackdated`, `today`) and the organisation's test mode.
  - `src/provenance/` — why a value is what it is: `provenanceStatement` (record in the write's batch), `getProvenance`, Zod entry, `renderCalculation`; API at `src/api/provenance.ts`.
  - `src/sales-drafts/` — sales contract drafting: `essentials.ts` (browser-safe: the captured essentials, `missingFields`, the template `buildClauses`), `sales-drafts.server.ts` (chat turn, customer match, edits), `interpret.server.ts` (Claude reads a message into essentials), `pdf.ts` (hand-written one-file PDF writer, no dependency), `contract-pdf.server.ts` (generate and `attachDraftPdfToContract`); API at `src/api/sales-drafts.ts`, page `src/routes/laimon.sales-draft.tsx`.
  - `src/laimon/` — the Laimon panel, Claude calls, extraction kinds, drafts; `confirm.server.ts` turns a confirmed draft into a contract, invoice or certificates (claim the draft, create with the F9 modules, attach the PDF and audit in `finishDraft`).
  - `src/linking/` — assisted linking: `proposeLinks(tenant, refs)` returns a proposal with reasons or a question with the open candidates; `draft-references.ts` maps draft fields to references. Certificate matching and registering is `src/quality/certificate-intake.server.ts`.
  - `src/versioning/` — the app version (`package.json` plus the build commit, injected by Vite `define`) and the typed release list behind `/releases`.
  - `src/calendars/` — publication calendars per metal reference: `publicationDays` / `countPublicationDays` (pure, inclusive ISO dates in UTC; the entry point for the hedging line split) and tenant-scoped, admin-only, audited editing in `calendars.server.ts`.
  - `src/contracts/`, `src/deliveries/`, `src/quality/analysis*`, `src/invoices/` — process objects (migration `0005_contracts.sql`): contracts with items, charges, container limits and pricing conditions (`listContractItems`, `listPricingConditions`, `listPricingLines` for the hedging engine); call-offs, deliveries, lots; inspection lots, analyses, certificates; invoices; documents (`documents.server.ts`, R2); the contract overview (`overview.server.ts`, `ContractOverviewPage.tsx`, route `process/:side/contracts/:contractId`).
  - `src/prices/` — metal prices (F5): `prices.server.ts` (`priceOn(tenant, referenceId, isoDate)` -> `{ value (USD/kg), status: 'KNOWN' | 'LAST_KNOWN', date } | null`, the read the hedging engine uses; `getPricePage`, `addManualPrice`, `nextOpenDate`), `upload.server.ts` (CSV download/upload), `price-file.ts` (the file layout, pure), `price-units.ts` (USD/kg <-> the reference's unit, trend), `averages.ts`, `chart-window.ts` (chart presets and panning) and the page components; API at `src/api/market-data.ts`.
  - `src/hedging/` — the metal pricing and hedging line engine: `qp.ts` (QP rules to dates), `split.ts` / `plan.ts` (pure split by cumulative rounding, price status, average), `quotes.server.ts`, `provisional.server.ts` (prices a provisional QP, writes nothing), `hedging.server.ts` (`generatePricingLines`, `hedgingLinesFor`, `listMetalPricingLines`, `refreshPrices`), `change.server.ts` (`changeHedgingLine`), `contract-sync.server.ts` (`syncHedgingLines` / `hedgeContract`, called by the contract save and `createLot`), `overview.server.ts` (`listHedgingLineRows`, filtered, reversal pairs grouped) with `views.ts` (row type, `hedgingUrl`, the URL scheme of `/process/hedging`), `LineTables.tsx` / `HedgingPage.tsx` (the tables), API `src/api/hedging.ts`; `fixtures/quote-table.ts` is the workbook's quote table; `migrations/0007_hedging.sql`.
  - `src/parameters/` — organisation parameters: a typed registry (one entry per parameter), `getParameter`/`setParameter`/`parameterHistory`, `threeWayMatchTolerance`, `exceedsTolerance`.
  - `src/config/env.ts` — the Worker settings, validated with Zod.
  - `src/db/` — the `Db` client, ids, the audit trail (`audit.ts`).
  - `src/test/` — test doubles: `db.ts` (PGlite in memory with the real migrations), `context.ts` (`testApp`, `call`, `signedInCookie`, `seedOrgWithUser`), `laimon-id.ts` (a fake LaimonID), `r2.ts` (in-memory R2), `main-flow.test.ts` (the end-to-end main flow).
- `src/settings/sections.ts` + `src/routes/settings-layout.tsx` — the Settings sub-menu; each section is `src/routes/settings.<section>.tsx`, backed by `src/api/settings.ts` and the section's own API file.
- `migrations/` — Postgres schema, applied in order and tracked in `schema_migrations` (`pnpm db:migrate`); `0001_init.sql` holds the whole schema (organisations, users, memberships, master data, metals, book metals and periods, reference source types, publication calendars, quality stages, organisation parameters, audit and provenance) and seeds organisation Hedgile. `db/reset-demo.sql` — the demo start state (`pnpm db:reset`).
  - `src/checks/` — F10 checks (migration `0010_checks.sql`): `spec.ts`/`spec.server.ts` (lot analysis vs contract min/max), `receipt*.ts` (goods receipt vs contract, Laimon explains flagged lines), `three-way.ts`/`three-way.server.ts` (invoice vs contract, delivery, quality), `qp.server.ts` (quotational-period price), `deviation.ts` (exact deviation and strict tolerance rule), `contract-checks.server.ts` (all of them for the overview); API `src/api/checks.ts`; UI sections inside the contract overview tabs.
  - `src/settings/locked-content.ts`, `LockedSettings.tsx`, `ValuationOverview.tsx` — static content and components for the locked Settings pages (connections, ledgers, valuation); `valuation.server.ts` reads each company's valuation method.

### Decisions
- Frontend and backend in one Worker and one repo (team choice, 21/11). The API is Hono under `/api`; keep routes thin and put business rules in feature modules (`*.server.ts`) that import neither Hono nor React, so an API can be split out later without rewriting logic.
- Stack moved to Laimonade's template (Hono, React SPA, Neon Postgres, LaimonID) on 2026-12-07 at the owner's request. Behaviour of the features did not change.
- Tenancy: every organisation-owned table has `organisation_id`, and every query on it goes through a function that takes a `Tenant` and filters on it. Never query those tables with an id alone. `src/tenancy/isolation.test.ts` checks each new read/write from a second organisation; extend it when you add one.
- Sign-in is LaimonID (team choice, 21/11; live since the 2026-12-07 move). There are no passwords. A user is found by issuer + subject; otherwise invitations for the verified email are claimed; otherwise the email equal to `BOOTSTRAP_ADMIN_EMAIL` becomes admin of Hedgile; otherwise there is no access (`/auth/signed-out?reason=no-access`). Only a verified email (`email_verified`) can claim an invitation or the bootstrap admin. Admins invite members by email and role (a membership with `user_id` NULL until claimed). Bumping `users.session_version` signs out older sessions. Membership and session version are re-checked on every request (`requireTenant`).
- Laimon never writes figures itself: extraction produces a draft (value, confidence, evidence per field) the user edits and confirms; only then is the object created, with the PDF attached and the extraction and confirmation in `audit_log`.
- Posting dates: every transaction table (contracts, receipts, analyses, invoices, quotes, prices) has `system_date TEXT NOT NULL DEFAULT now_iso()` (ISO text, set by the database) and `posting_date TEXT NOT NULL` (ISO `YYYY-MM-DD`, UTC). Validate input with `postingDateSchema({ testMode: await getTestMode(tenant) })` (defaults to today, past allowed, future refused outside test mode), use `PostingDateField` in forms, `PostingDates` for display, and `rowClassName({ backtrading: isBackdated(...) })` for list rows.
- Provenance: every stored or calculated figure records provenance in the same batch as the write (`provenanceStatement`), and is shown with `ProvenanceValue`. Formulas are stored as readable text plus named inputs, never evaluated. `value_provenance` and `audit_log` have a `seq` identity column that gives the exact newest-first order.
- Releases: a release is cut by adding its entry (changes from Laimonade's done items) at the top of `src/versioning/releases.ts` and bumping `package.json` `version` to match, in the same merge to `main`; a test checks the two agree. The Worker never calls Laimonade.
- Parameters live in `organisation_parameters` (text values, parsed by the registry's Zod schema; no row means the registry default). Read them with `getParameter` at the moment of use, never cache; changes are admin only and audited as `parameter.changed` with `{ key, oldValue, newValue }`. The three-way match flags a field only when its deviation is strictly more than the tolerance (exactly at it passes).
- Logging: always through `createLogger()` in `src/utils/logger.ts`, never `console.*` directly (ESLint enforces it).
- Quantities and values: convert with `src/units` (`convert`, exact decimals, no floats) and round only at the end of a calculation (`roundQuantity` 5 decimals, `roundValue` 2, half up). Never round intermediate steps.
- Menu entries without a module open a placeholder page; locked entries have no path at all.
- Reporting currency: `companies.reporting_currency` is the only copy, read and written by both Master Data > Companies and Settings > Currencies. NULL means "follows the base currency" and shows as "USD (default)"; choosing the base currency stores NULL (also through the company form). Always read it through `effectiveReportingCurrency()`. Only admins change it; base currency is never changed per entity.
- Business partners: contracts reference a vendor or customer by its stable `business_partners.id` (`bp_...`), never by name or number, and pick it through `pickPartner(tenant, id, role)` (refuses another organisation's partner and the wrong role). The number (V000001 / C000001) is generated per organisation and role and never changes.
- Material typical analysis: stored per element with its basis (NWW wet / NDW dry) in `material_typical_analysis`, shown as quality stage TA. A contract item defaults its quality with `defaultQualityFromTypicalAnalysis(tenant, materialId)` (null stage when TA is not an active stage). Payable metals are any number of element symbols. `materials.dangerous_goods` is locked (always false).
- Metals: `src/markets/` owns `metals` and the references of `metal_references`. A metal is in use (cannot be deleted) when `metalUsage(tenant, metalId)` returns reasons; later modules add their reasons there. Renaming a metal also updates `metal_references.metal`, which the menu shows.
- Process objects: numbers are PC/SC000001 (contracts), `<contract>/<nn>` call-offs, `<call-off>/<n>` deliveries, `<delivery>/<nn>` lots, IL/CE000001, PI/SI000001. A contract's pricing lines are kept in step with its items by item `line_no`. The QP rule is an enum (spot, first_n_business_days, month_average, fixed_month; `qpRuleText` renders it). The active quality of a lot is its final analysis (FA), else PA, else TA. Weights and invoice figures are exact decimals computed in the write's batch with provenance (`kg:<El>`, `pct:<El>`, `amount:<El>`, `charge:<code>`); the contract overview lists its figures in `overviewFigures` and a test checks each has provenance. Validation errors of these modules extend `FieldInputError` (`src/contracts/input-error.ts`) and `guardedWrite` turns them into a 400. Invoices are shown from the contract while the Invoices menu entry stays locked.
- Quality stages: a **locked** stage is a pre-set stage not available yet; it shows a lock and users cannot activate or deactivate it (only active <-> inactive for unlocked stages). Locked stages can still be renamed or reordered. Stages users add start active; codes are two uppercase letters, unique per organisation. Later modules read `activeQualityStages(tenant)`.

- Prices: `prices` holds one row per reference and quote date (`price_date`, unique), always in USD per kg (`value NUMERIC(24,12)`); the reference's `price_unit` (kg, lb or mt; LME nickel USD/t, MB cobalt USD/lb) only says how it is typed, uploaded, downloaded and shown (`priceToKg` / `priceFromKg`, exact, rounded half up only for display). A price date must be a publication day of the reference's calendar and not in the future outside test mode; its posting date defaults to today. Each price is written with its provenance (manual: trigger manual; upload and seed: trigger market, formula `uploaded price` with the file and line) in one batch. `source_type` and `attachment_id` per price tell the source and the uploaded file (object type `price_upload`); the newest row (`seq`) is the "latest update" on the page. An upload never overwrites a date that already has a price: equal prices are kept, different ones are returned as `conflicts`. Files are CSV (no spreadsheet library): `Date` then one column per reference headed `<reference name> (USD/t)`; dates ISO or dd/mm/yyyy.
- KNOWN / LAST KNOWN is decided by `priceOn`: a price on the asked date is KNOWN, otherwise the latest earlier one is LAST_KNOWN, none is null. The seed data (01/11/2018 to 31/12/2018) lives in migration 0004 and in `db/reset-demo.sql` (keep both in step); its values are the Excel Metal Quote Table figures (sheet Metal_Quote_Table, USD/kg, only "Quote Day" rows). The seed adds the MB Cobalt holiday 26/12/2018 that the Excel marks as a bank holiday.

- Books: only metals (not metalloids or non-metals) can be activated, checked on the server against `src/books/elements.ts`. Periods of one book metal never overlap (inclusive dates, `valid_to` NULL = open-ended); a period whose `valid_to` is before today (UTC) cannot change status. Activation creates the `metals` row if missing, a `book_metals` row (kg, the organisation's base currency) and an active period from today.
- Laimon partner matching (`src/laimon/partner-match.server.ts`): matches by whole words of the name, ignoring case, accents and legal forms (AG, Ltd, ...), within one role; one best hit links, several are `ambiguous` (the user picks), none gives a `proposed` partner. Matching never writes; `confirmPartnerProposal` creates the partner. The specimen extraction test (`src/laimon/specimens.test.ts`, reference figures in `specimens.ts`) fakes Claude and runs in CI through `pnpm test`; its fixtures are modelled on the item descriptions, not the real PDFs.

- Sales contract drafts: a draft (`sales_drafts`) is not the contract. Laimon only reads what the user said into typed essentials (never ids, never calculated figures); the server decides what is missing (`missingFields`) and asks only for that. The customer counts as present only when linked to master data through `matchPartner`. Wording is stored as clauses; a clause the user edited (`edited`) is kept when the template is rebuilt. The PDF is written by `src/sales-drafts/pdf.ts` (standard Helvetica, brand blue `BRAND_HEX`, a test keeps it equal to `--brand`); it is stored in R2 as an attachment of the draft, and `attachDraftPdfToContract` moves it to the sales contract (object type `sales_contract`) when the contracts module has created it. A backdated posting date is flagged, never blocked.
- Hedging lines: only the final QP creates `metal_hedging_lines` (one per quote day, per lot when the item has lots, the rest without a lot); a provisional QP is only priced. The pricing line's price is the plain average of its active hedging lines, calculated on read. A KNOWN line is frozen by a database trigger: a change inserts a negative reversal line plus a new line (both with provenance, audited `hedging_line.changed`). Backtrading = QP start before the posting date. Sync is idempotent by line signature.
- Linking: a document is linked only when its printed reference matches exactly one contract (`contracts.number` or `contracts.external_number`, the counterparty's number such as P118317, also the "client reference" on certificates; `counterparty_reference` is their own reference); otherwise Laimon asks. The user's answer (`contractId`, `deliveryId`, `settlesInvoiceId`, `partnerId`) is taken as given. An open delivery is one of an open contract with no final invoice; an open provisional invoice is one no final invoice settles (a final invoice tied by `settles_invoice_id` settles that one; an untied final invoice settles all provisional invoices of its delivery). Inspection lots and certificates keep the printed number in `external_number`.
- Confirming a draft claims it first (status `confirmed`) and gives it back if creating the object fails; the objects are created by the F9 modules in their own batches, then `finishDraft` writes the attachment, the draft's `object_id` and the `laimon.confirmed` audit row in one batch.
- Checks: `contract_item_quality` has `min_pct`/`max_pct` (the limits; `percentage` stays the typical value; both NULL means no limit; at a limit is within). Deviations are exact (`src/checks/deviation.ts`: (actual - expected) / |expected| x 100), flagged only when strictly above the tolerance, same rule as `exceedsTolerance`. The three-way match compares the invoice with the delivery's lots (weights, metal kg), the active quality (a final invoice uses FA else PA else TA; a provisional invoice never FA; weighted by NDW), the contract's payable % and charges, and a recalculation with the quotational-period price: a final invoice uses the contract's QP rule as written, a provisional invoice applies the same rule to the delivery month itself (offset 0). QP prices are averaged from `prices` (first n publication days of the reference's calendar); with no price published the row is "n/a", never flagged. The goods receipt check compares the delivery's NWW with the call-off quantity and each metal's received kg with the pricing condition's metal quantity (pro rata to the call-off); threshold is parameter `receipt_deviation_threshold_pct` (default 10). Laimon only writes the explanation of a flagged line; the flag and figures come from the rules, and without Laimon the rule-based explanation stands.

### Domain terms
- **Publication calendar**: the ISO weekdays (1 = Monday ... 7 = Sunday) on which a metal reference publishes, minus its holidays; a reference with no calendar row publishes on no day.
- **Organisation** (tenant): a customer company using Hedgile; seed organisation is **Hedgile** (`org_hedgile`), also the demo tenant.
- **Membership / role**: a user in an organisation as `admin` (settings, members) or `user`.
- **Metal reference**: a published price series for a metal (e.g. LME Nickel Cash); Market Data > Metals lists one entry per active reference.
- **KNOWN / LAST KNOWN**: a price published for that date / the latest earlier price used because that date has none yet.
- **Backtrading line**: a line entered with a date in the past; shown light red (`rowClassName({ backtrading: true })`).
- **System date**: when a transaction row was written (`system_date`); set by the database, never edited.
- **Posting date**: the date a transaction counts for (`posting_date`); defaults to today, earlier dates are backdated, later dates need test mode.
- **Test mode**: an organisation setting (`organisations.test_mode`, admin only, audited) that allows future posting dates; shown as a badge in the top bar.
- **Provenance**: the record of why a value is what it is: trigger, automatic or manual, who, when, and for calculated values the formula with its inputs (`value_provenance`, append-only; the newest row is current).
- **Trigger**: what caused a value: `market`, `quantity`, `quality`, `pricing_conditions` or `manual`.
- **Book metal**: a metal the organisation keeps books for, with a base UoM, a base currency and active/inactive periods; "active" means an active period covers today.
- **Book metal / market-only metal**: a metal with a `book_metals` row (books are kept) vs one only followed in the market; shown in another colour in Settings > Markets.
- **Source** (of a reference): how its prices arrive (Manual, Upload, Connection; `source_type`); `source` is the publisher (LME, MB).
- **Draft** (Laimon): what Laimon read from a document, waiting for the user to confirm.

### Gotchas
- Hedging sync runs in a second batch after the contract save and never fails the save: a pricing line that cannot be split (no calendar, no quality) is logged and retried on the next save. Deleting a pricing condition cascades its hedging lines, KNOWN ones included. The app's lb factor (2.20462262) differs from the workbook's 2.20462, so cobalt shows 13.8346 USD/lb versus the workbook's 13.83458. The 0004 seed holds the workbook prices up to 31/12/2018; tests that need later quotes load the full workbook table with `hedgileWithQuoteTable`.
- After changing `wrangler.jsonc`, run `pnpm cf-typegen` and commit `worker-configuration.d.ts`. Secrets are typed in `src/env.d.ts`.
- Workers are not Node: no `fs`, no `process.env` at runtime. Settings come from the Hono context (`c.env`, validated in `src/config/env.ts`).
- Settings the team changes in the dashboard must be secrets: `wrangler deploy` overwrites plain vars with `wrangler.jsonc`.
- Postgres: placeholders are `$1`, `$2`; quote camelCase aliases (`AS "sortOrder"`) or they come back lower-case; `COUNT(*)` and other BIGINT values come back as strings (use `COUNT(*)::int`); JSONB comes back parsed, so write it with `JSON.stringify`.
- `db.batch` is atomic; use it when several writes must succeed together (e.g. a record plus its audit or provenance row).
- Neon's HTTP driver cannot run multi-statement scripts; `scripts/migrate.ts` uses a WebSocket `Pool` for that.
- `*.server.ts` files must never be imported by `src/routes/*` or `src/web/*` (they would end up in the browser bundle); the browser calls `/api` through `src/web/api.ts`.
- `.dev.vars` must sit next to the wrangler config that wrangler runs with: for `wrangler dev -c dist/hedgileapp/wrangler.json` that is `dist/hedgileapp/`. `pnpm dev` (Vite) reads the one in the repository root.
- Only `main` is deployed (team choice, 21/11: no branch previews). Check a branch locally with `pnpm dev`.
- Prettier skips AGENTS.md (see `.prettierignore`): Laimonade replaces the standards section exactly as written.

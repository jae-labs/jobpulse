# AGENTS.md

## Mission

- Treat this repository as production infrastructure for JobPulse (frontend, Supabase schema/RLS, and Python scraper).
- Optimize for high performance, customizable dashboard layout, responsive hairline dark UI,
  and robust Supabase data synchronization.
- Maintain strict TypeScript type safety and quick verification cycles.

## Maintainer Preferences

- Documentation and code comments describe the current system in present tense: what it does,
  where it lives, how to use or change it, and why its constraints exist.
- Do not include development timelines, personal names or attribution, approval anecdotes,
  editorial dates, past PR or commit references, before/after narratives, or historical reports.
  Keep technical identifiers, operational commands, and domain data accurate.
- Express regression guidance as behavior contracts linked to executable tests, without incident
  narratives or finding IDs. Preserve negative security tests and database invariants.
- Run required local checks before opening or updating a PR.
- Update affected docs and CI workflows in the same change when needed.
- Never edit applied database migrations, bypass checks, expose secrets, or reset developer data.
  Hosted schema and configuration changes remain separate from publishing source.
- Apply these preferences to READMEs, guides, agent instructions, templates, and code comments.
  If a requested behavior conflicts with an unclear preference, ask a focused question and update
  the authoritative instructions with the answer.

## Start Here

- Use the Node version in `.nvmrc` and the pnpm version in `package.json`.
- Install dependencies: `pnpm install`
- Install Git hooks: `pnpm run prepare` (or `lefthook install`); run manually with `lefthook run pre-commit`
- Start local development: `make dev` (or `pnpm run dev`)
  - Starts the local Supabase Docker stack and Vite using local URL/keys (no hosted `.env` needed).
  - Prompts to restore the newest `.backups/` snapshot when one exists.
- Use `make help` to discover local database, backup, and Storage commands.
- Use `pnpm run dev:hosted` only when intentionally developing against hosted Supabase credentials in `.env`.
- Full local completion gate: `make check` (`pnpm run check` is frontend-only).
- UI component catalog: `make storybook` (or `pnpm run storybook`); verify changes with `pnpm run build-storybook`.

## Required Verification

### Scraper measurement and improvement process

- Treat every scrape as a measurement checkpoint (`make scrape` and durable workers archive a source report
  alongside ignored logs; report failures stay visible without undoing crawl work).
- Start bounded batches at `make scrape ARGS="--limit 10 --concurrency 2"`, review logs and reports before
  raising bounds (at most 50 tasks and 4 concurrent slots), and never override remote/six-hour cooldowns or
  infer safe quotas from a short successful sample.
- Use public-page evidence and bounded probes before changing routes or parsers; add a synthetic fixture and
  run relevant checks before remeasuring. Treat challenges/captchas as blocked outcomes—never bypass or rotate
  identities.
- Evaluate accuracy and completeness alongside speed (job identities, counts, pagination, detail-body coverage;
  unpublished fields stay unknown). Keep operational run artifacts ignored and maintain detailed process rules
  in [`docs/OPERATIONS.md`](docs/OPERATIONS.md) and contracts in [`docs/SCRAPER_ARCHITECTURE.md`](docs/SCRAPER_ARCHITECTURE.md).

## Testing

Follow the [JAE Labs testing guidelines](https://github.com/jae-labs/.github/blob/main/AGENTS.md#testing).

Run `make check` before completion. It runs frontend lint, TypeScript, Vitest/Node tests,
and production build (`pnpm run check`), plus scraper Ruff, Pyright, and pytest.
The Codecov badge measures frontend and UI coverage only. Scraper CI reports statement and
branch coverage separately in the `scraper-coverage` XML artifact without a numerical
merge threshold; use uncovered behavior to guide targeted tests, not to chase a percentage.

Additional gates:

- Browser changes: `pnpm run test:browser` runs the Storybook visual suite and application Chromium flows.
  UI package changes also require `pnpm run test:ui` for Storybook interaction and accessibility tests.
  Update visual fixtures only for intentional changes and inspect every changed screenshot.
- Scraper package changes: `make scrape-package`; durable crawl/worker changes: `pnpm run db:test:crawl`.
- Every completed change: `pnpm run db:test:tenancy`; never reset a developer database to pass it.
- Database or matching changes: all SQL suites via `pnpm run db:test`, plus the relevant integration checks in [Release & Recovery](docs/RELEASE_AND_RECOVERY.md).

## Repo Shape & Routing

| Boundary | Entry points |
| --- | --- |
| App shell and navigation | `src/main.tsx`, `src/App.tsx`, `src/components/dashboard/navigation.ts` |
| Views and charts | `src/components/`; detailed topology in [Components](docs/COMPONENTS.md) |
| Shared design system | `packages/ui/src/index.ts`, `packages/ui/src/tokens.css`; read [package agent rules](packages/ui/AGENTS.md) and [design guide](packages/ui/DESIGN.md) before edits |
| Server state | `src/hooks/use-queries.ts`, domain query hooks, `src/lib/query-keys.ts` |
| Profiles and scoring | `src/lib/user-profile.ts`, `src/lib/default-profile.ts`, `src/components/profile/` |
| Localization | `src/lib/i18n.ts`, [`en`](src/locales/en/translation.json) and [`pt-BR`](src/locales/pt-BR/translation.json) translations |
| Database | `supabase/migrations/`, `supabase/config.toml`; generated models in `src/types/database.types.ts` and `services/scraper/src/jobpulse_scraper/database/models.py` |
| Scraper | `services/scraper/app.py`; packages: [`config`](services/scraper/src/jobpulse_scraper/config/), [`scrapers`](services/scraper/src/jobpulse_scraper/scrapers/), [`pipeline`](services/scraper/src/jobpulse_scraper/pipeline/), [`engine`](services/scraper/src/jobpulse_scraper/engine/), [`database`](services/scraper/src/jobpulse_scraper/database/), [`network`](services/scraper/src/jobpulse_scraper/network/), [`runtime`](services/scraper/src/jobpulse_scraper/runtime/), [`server`](services/scraper/src/jobpulse_scraper/server/) |

Pipeline statuses are `new`, `applied`, `interviewing`, `rejected`, `not_interested`.
Saved is the independent owner-only `is_saved` bookmark, not a stage.

## Documentation & Progressive Discovery

[`docs/README.md`](docs/README.md) is the canonical documentation index. Use the table below as the fast
routing layer; consult the index when a task crosses domains or when adding, renaming, consolidating, or
retiring documentation.

| Domain / Task | Document | Read When / Trigger | Key Invariants |
| --- | --- | --- | --- |
| **System Architecture** | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Altering runtime boundaries, state topology, or auth flow | Keep `App.tsx` shell lean; manage server state via TanStack Query. |
| **Scraper & Ingestion Pipeline** | [`docs/SCRAPER_ARCHITECTURE.md`](docs/SCRAPER_ARCHITECTURE.md) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md) | Modifying adapters, board discovery, crawl/enrichment commands, websites.yaml, or scoring | Keep Python separate from web; service role key only for scraper. |
| **Component Hierarchy** | [`docs/COMPONENTS.md`](docs/COMPONENTS.md) | Adding views, modifying master-detail, or refactoring layouts | Preserve component boundaries; avoid prop drilling; keep views modular. |
| **Design System & Tokens** | [`packages/ui/DESIGN.md`](packages/ui/DESIGN.md) and [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) | Adding package UI, modifying colors, or adjusting tokens | Read `packages/ui/AGENTS.md`; use `--ds-*` tokens and keep application imports out of `packages/ui/`. |
| **Database & Migrations** | [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) | Modifying tables, RPC functions, or database triggers | Forward migrations only; never edit applied migrations; regenerate types. |
| **Security & Multi-Tenancy** | [`docs/SECURITY_AND_MULTI_TENANCY.md`](docs/SECURITY_AND_MULTI_TENANCY.md) | Updating RLS policies, storage buckets, or auth boundaries | Ensure RLS on every table; isolate storage objects by `auth.uid()`. |
| **Error Tracking & Monitoring** | [`docs/ERROR_TRACKING_AND_MONITORING.md`](docs/ERROR_TRACKING_AND_MONITORING.md) | Touching error handling, Sentry config, or CSP headers | Never log PII; ensure CSP connect-src permits ingest endpoints. |
| **Performance & Scalability** | [`docs/PERFORMANCE_AND_SCALABILITY.md`](docs/PERFORMANCE_AND_SCALABILITY.md) | Tuning virtualization, main-thread performance, reflows, or caching | Zero forced reflows; stable virtual refs; memoized trees; single-pass $O(N)$ loops. |
| **Standards & Conventions** | [`docs/STANDARDS_AND_CONVENTIONS.md`](docs/STANDARDS_AND_CONVENTIONS.md) | Reviewing code style, TanStack Query patterns, git hooks, or CI | Strict TypeScript; no `any`; typed query keys; automated git hooks and CI. |
| **Accessibility & Quality** | [`docs/QUALITY_ACCESSIBILITY_AND_COMPATIBILITY.md`](docs/QUALITY_ACCESSIBILITY_AND_COMPATIBILITY.md) | Modifying keyboard navigation, focus management, or i18n | WCAG 2.1 AA baseline; keyboard shortcuts (`↑`/`↓`, `Cmd+K`); full i18n strings. |
| **Local Workflow & Backups** | [`docs/LOCAL_DEVELOPMENT.md`](docs/LOCAL_DEVELOPMENT.md) | Working with local Supabase, Docker, seed data, company datasets, or backups | Use local credentials; never commit `.data/`, `.backups/` or secrets. |
| **Release & Recovery** | [`docs/RELEASE_AND_RECOVERY.md`](docs/RELEASE_AND_RECOVERY.md) | Pre-deployment verification, launch gates, or incident response | Follow Required Verification; verify backup snapshots before schema changes. |
| **Regression Prevention** | [`docs/REGRESSION_PREVENTION.md`](docs/REGRESSION_PREVENTION.md) | Changing private data flows, matching, telemetry, catalog queries, or removing old code | Preserve the behavior-to-test matrix; remove redundant paths without removing safety evidence. |

### Documentation maintenance

- Extend the closest maintained guide before adding a new one. Update [`docs/README.md`](docs/README.md),
  this routing table, and affected README links in the same change when adding, renaming, or retiring a guide.
- Keep normative completion gates in [Required Verification](#required-verification); other guides link here.
- Run `pnpm run lint` after documentation changes to verify links, anchors, scripts, source paths, CI jobs, and index metadata.

## Make Changes Safely

- Prefer small, focused diffs; keep `App.tsx` lean and manage server state via TanStack Query hooks in `src/hooks/use-queries.ts`.
- Keep Supabase queries/mutations strongly typed via `src/types/database.types.ts` and `src/types/job.ts`.
- Consume all user-facing copy via `useTranslation().t` and format dates/numbers via `formatDate`/`formatNumber`.
- Never expose service-role or privileged backend credentials to frontend code; use only `VITE_SUPABASE_*` publishable keys.
- Preserve accessibility, keyboard shortcuts (`Cmd+K`/`Ctrl+K`), and responsive layout; keep chart tooltips focused on labels/values without repeated "Click to view" hints.
- Prevent forced reflows (`getCachedCssVar` in `src/lib/chart-theme.ts`), keep `isAnimationActive={false}` on multi-chart surfaces, and preserve `getCardRefCallback(id)` in virtualized lists.
- Use semantic `--ds-*` tokens and `@jae-labs/ui` primitives for new UI; keep `packages/ui/` free of JobPulse domain imports, Supabase, routes, and translation hooks.

## Update Triggers

- **Schema / RLS**: create a forward migration (`pnpm run db:migration <name>`), never edit applied migrations,
  sync TS and Python types (`make db-types` or `pnpm run db:types`), verify parity (`git diff src/types/database.types.ts services/scraper/src/jobpulse_scraper/database/models.py`
  and `pnpm run db:diff`), and apply pending versions on an existing developer DB with `supabase migration up --local` (never auto-reset).
- **Queries / mutations**: update `src/hooks/use-queries.ts` and cache invalidation via `src/lib/query-keys.ts`.
- **Job models / pipeline stages**: update `src/types/job.ts`, `src/components/jobs/`, and charts together.
- **Profile matching**: update `src/lib/default-profile.ts`, `src/lib/user-profile.ts`, and `src/components/profile/ProfileView.tsx`.
- **Navigation / views**: update `src/components/dashboard/navigation.ts`, `src/App.tsx`, and `src/components/ui/CommandMenu.tsx`.
- **Copy / badges / languages**: update both `src/locales/en/translation.json` and `src/locales/pt-BR/translation.json`.

## Mandatory Tenant Isolation & Regression Contracts

Read [`docs/SECURITY_AND_MULTI_TENANCY.md`](docs/SECURITY_AND_MULTI_TENANCY.md) and
[`docs/REGRESSION_PREVENTION.md`](docs/REGRESSION_PREVENTION.md) before modifying auth, RLS, storage,
private data flows, matching, telemetry, or catalog queries.

- **Database-enforced isolation**: Enforce tenancy via `auth.uid()` (never frontend filters, request UUIDs, email, or `user_metadata`). Classify every new public table/view and browser RPC in `supabase/tests/helpers/tenant_contract.sql`. `SECURITY DEFINER` functions need fixed `search_path`, explicit grants, and caller ownership checks; browser access to internal scoring/vector tables is forbidden.
- **Negative tenancy tests**: Add two-member `authenticated`/`anon` negative tests (rollback-only synthetic fixtures) whenever changing tables, policies, RPCs, Storage, or auth boundaries. Report isolation failures as release blockers.
- **Client identity boundaries**: Remount account view state on UID change, scope every `queryKeys` entry by active UID (classified/tested in `src/lib/query-keys.test.ts`), guard async tenant calls with `withActiveUser`, never retain tenant `placeholderData`, and clear private caches on logout.
- **Matching, catalog, & availability**: PostgreSQL owns matching enqueueing and atomic count+page filtering (same SQL statement). Overview metrics use assessed jobs only with visible coverage. Age or empty crawls never prove closure; deduplication preserves candidate tracking.
- **Telemetry & fixtures**: Import Sentry only in `src/lib/sentry.ts`; use `reportError`/`warn` in `src/lib/logger.ts` with zero PII, tracing, or replay. Keep defaults/fixtures synthetic; never reuse real profiles or documents.
- **Honest reporting**: Report source changes, applied migrations, and deployed frontend behavior separately. Never bypass guards, loosen assertions, or reset a developer DB to pass a gate.

## Boundaries

- Do not commit `.env`, sensitive tokens, or `.backups/` (may contain production DB/Storage data).
- Keep company runtime datasets, SQLite sidecars, and AI caches in Git-ignored `.data/` (`services/scraper/src/jobpulse_scraper/paths.py`), never `.backups/`.
- Never let TypeScript and Python database types drift (`make db-types`).
- Do not downgrade compiler/lint settings, introduce server-only packages into client bundles, or include generated artifacts in reviews.
- Read `README.md`, `docs/LOCAL_DEVELOPMENT.md`, `.nvmrc`, `lefthook.yml`, and `package.json` before altering developer workflows.

## Engineering Principles & Org Standards

Follow the shared JAE Labs [engineering principles](https://github.com/jae-labs/.github/blob/main/AGENTS.md#engineering-principles), [CI and security](https://github.com/jae-labs/.github/blob/main/AGENTS.md#ci-and-security), [dependencies and releases](https://github.com/jae-labs/.github/blob/main/AGENTS.md#dependencies-and-releases), and [pull request rules](https://github.com/jae-labs/.github/blob/main/AGENTS.md#pull-requests).

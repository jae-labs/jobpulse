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
- All code changes must go through a pull request with passing CI checks; merge only after CI passes.
  Run required local checks before opening or updating a PR.
- Update affected docs and CI workflows in the same change when needed.
- Keep tests aligned with behavior changes. Add tests for new behavior, update tests when behavior changes, and remove tests for deleted behavior while keeping coverage for behavior that remains.
- Use synthetic fixtures, assert observable outcomes, and run the relevant tests before submitting changes.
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

### Completion gates

Run `make check` before completion. It runs frontend lint, TypeScript, Vitest/Node tests,
and production build (`pnpm run check`), plus scraper Ruff, Pyright, and pytest.

Additional gates:

- UI package changes: `pnpm run build-storybook`, `pnpm run test:ui`, and `pnpm run test:ui:visual`.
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
| Server state | `src/hooks/useQueries.ts`, domain query hooks, `src/lib/queryKeys.ts` |
| Profiles and scoring | `src/lib/userProfile.ts`, `src/lib/defaultProfile.ts`, `src/components/profile/` |
| Localization | `src/lib/i18n.ts`, `src/locales/{en,pt-BR}/translation.json` |
| Database | `supabase/migrations/`, `supabase/config.toml`; generated models in `src/types/database.types.ts` and `services/scraper/src/jobpulse_scraper/database/models.py` |
| Scraper | `services/scraper/app.py`, `services/scraper/src/jobpulse_scraper/{config,scrapers,pipeline,engine,database,network,runtime,server}/` |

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

- Prefer small, focused diffs; keep `App.tsx` lean and manage server state via TanStack Query hooks in `src/hooks/useQueries.ts`.
- Keep Supabase queries/mutations strongly typed via `src/types/database.types.ts` and `src/types/job.ts`.
- Consume all user-facing copy via `useTranslation().t` and format dates/numbers via `formatDate`/`formatNumber`.
- Never expose service-role or privileged backend credentials to frontend code; use only `VITE_SUPABASE_*` publishable keys.
- Preserve accessibility, keyboard shortcuts (`Cmd+K`/`Ctrl+K`), and responsive layout; keep chart tooltips focused on labels/values without repeated "Click to view" hints.
- Prevent forced reflows (`getCachedCssVar` in `src/lib/chartTheme.ts`), keep `isAnimationActive={false}` on multi-chart surfaces, and preserve `getCardRefCallback(id)` in virtualized lists.
- Use semantic `--ds-*` tokens and `@jae-labs/ui` primitives for new UI; keep `packages/ui/` free of JobPulse domain imports, Supabase, routes, and translation hooks.

## Update Triggers

- **Schema / RLS**: create a forward migration (`pnpm run db:migration <name>`), never edit applied migrations,
  sync TS and Python types (`make db-types` or `pnpm run db:types`), verify parity (`git diff src/types/database.types.ts services/scraper/src/jobpulse_scraper/database/models.py`
  and `pnpm run db:diff`), and apply pending versions on an existing developer DB with `supabase migration up --local` (never auto-reset).
- **Queries / mutations**: update `src/hooks/useQueries.ts` and cache invalidation via `src/lib/queryKeys.ts`.
- **Job models / pipeline stages**: update `src/types/job.ts`, `src/components/jobs/`, and charts together.
- **Profile matching**: update `src/lib/defaultProfile.ts`, `src/lib/userProfile.ts`, and `src/components/profile/ProfileView.tsx`.
- **Navigation / views**: update `src/components/dashboard/navigation.ts`, `src/App.tsx`, and `src/components/ui/CommandMenu.tsx`.
- **Copy / badges / languages**: update both `src/locales/en/translation.json` and `src/locales/pt-BR/translation.json`.

## Mandatory Tenant Isolation & Regression Contracts

Read [`docs/SECURITY_AND_MULTI_TENANCY.md`](docs/SECURITY_AND_MULTI_TENANCY.md) and
[`docs/REGRESSION_PREVENTION.md`](docs/REGRESSION_PREVENTION.md) before modifying auth, RLS, storage,
private data flows, matching, telemetry, or catalog queries.

- **Database-enforced isolation**: Enforce tenancy via `auth.uid()` (never frontend filters, request UUIDs, email, or `user_metadata`). Classify every new public table/view and browser RPC in `supabase/tests/helpers/tenant_contract.sql`. `SECURITY DEFINER` functions need fixed `search_path`, explicit grants, and caller ownership checks; browser access to internal scoring/vector tables is forbidden.
- **Negative tenancy tests**: Add two-member `authenticated`/`anon` negative tests (rollback-only synthetic fixtures) whenever changing tables, policies, RPCs, Storage, or auth boundaries. Report isolation failures as release blockers.
- **Client identity boundaries**: Remount account view state on UID change, scope every `queryKeys` entry by active UID (classified/tested in `src/lib/queryKeys.test.ts`), guard async tenant calls with `withActiveUser`, never retain tenant `placeholderData`, and clear private caches on logout.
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

This repository follows the shared `jae-labs` engineering principles and baseline standards:

- **Principles**:
  - **Reusability**: Centralize shared CI/CD, security, auditing, and telemetry in `jae-labs/.github` (`@main`); keep consumer workflows thin and declarative.
  - **Predictability**: Pin toolchains, lockfiles, and third-party action commit SHAs; fail closed on missing checks or ambiguous inputs.
  - **Consistency**: Keep `README.md` structure (title, badges, overview, quick start, contributing, agent notes, license), `Makefile` (`make ci`), `lefthook.yml`, `.gitignore`, `CODEOWNERS` (`* @jae-labs/maintainers`), `.markdownlint-cli2.yaml`, and daily grouped `.github/dependabot.yml` aligned across `jae-labs`.
  - **Idempotency**: Scripts, hooks, builds, and CI steps must produce the same result on re-run without side effects.
  - **Correctness**: All changes go through pull requests with passing `CI Gate` (`ci-gate-results@main`) and strict branch protection; never bypass checks.
  - **Simplicity**: Avoid unnecessary abstractions, dead code, comments in workflow YAML files, and standalone `docs/` folders outside complex multi-service projects (`jobpulse`).
- **Central `.github` CI/CD**: `jae-labs/.github` hosts org-wide community health files (`profile/`, `CODEOWNERS`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`) and shared `reusable-{ci,cd,ops}-*.yml` / `repo-*.yml` workflows. Consumer repos keep the 5 canonical callers (`ci.yml`, `ci-telemetry.yml`, `dependabot-auto-merge.yml`, `license-report.yml`, `security-advisory.yml`) with `permissions: {}`, `pull_request.types: [opened, synchronize, reopened, ready_for_review]` (no `edited`), `concurrency.cancel-in-progress: ${{ github.event_name == 'pull_request' }}`, path-filtered change detection, and zero comments in workflow YAML files.
- **Repo Basics**:
  - Run `lefthook install` to enable local pre-commit checks (`markdownlint-cli2`, `actionlint`, `gitleaks`, plus ecosystem linters).
  - Keep `.gitignore` tailored to the repo's stack (build artifacts, caches, OS/IDE files, `.env*` with `!.env.example`, AI tooling state).
  - Never commit secrets; use Doppler or GitHub Secrets for runtime credentials.
  - Squash-merge PRs (branches auto-delete on merge) and keep `AGENTS.md`, `README.md`, and `Makefile` in sync when structure or commands change.

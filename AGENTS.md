# AGENTS.md

<!-- jae-labs:org-standards:begin -->
<!-- Managed by jae-labs/.github — do not edit manually -->

## Org Standards

Shared engineering standards for all `jae-labs` repositories, synced from `jae-labs/.github`. Repository-specific sections below this managed block specialize these defaults for local stacks and commands, except where an org rule is a hard security, secrets, or governance boundary.

### Engineering Principles

- **Priority order**: `Safety > Correctness > Maintainability > Speed`.
- **Reusability**: Centralize shared CI/CD, security, governance, and telemetry in `jae-labs/.github` (`@<sha> # main`, updated by Renovate); keep consumer repos thin and declarative.
- **Predictability**: Pin toolchains, lockfiles, and third-party action commit SHAs; fail closed on missing checks or ambiguous inputs.
- **Consistency**: Follow shared repo layout, naming, testing, release, and validation conventions across all ecosystems.
- **Idempotency**: Scripts, hooks, builds, and CI jobs must be safe to re-run without unintended side effects.
- **Correctness**: Evidence before completion—never report checks as passing without running them after the final edit, and never substitute fake flows, decorative stubs, or weakened assertions/thresholds.
- **Simplicity & surgical scope**: Avoid speculative abstractions, duplicate logic, dead code, inline workflow boilerplate, and comments inside workflow YAML. Keep diffs scoped to the task; do not mix unrelated refactors or formatting churn into feature/fix PRs.
- **Ask before high-blast-radius ambiguity**: Stop and ask when requirements conflict, scope is unclear, or a change is destructive or alters auth, schemas, public APIs, or security posture.

### Code Quality, Reliability & Compatibility

- **Verify external APIs**: Check pinned lockfiles and official documentation before writing or changing external SDK, CLI, API, or IaC syntax—never guess parameters from memory.
- **Validate & secure boundaries**: Validate untrusted inputs (HTTP requests, forms, env config, third-party APIs, LLM output) once at trust boundaries with typed schemas; encode outputs for their destination (prevent XSS/injection); parameterize all database and shell queries; enforce authorization server-side or in the database (never trust client filters); never disable TLS verification.
- **Keep checks and client boundaries intact**: Never weaken compiler, linter, or `shellcheck` rules or bypass integrity checks (`sha256`) without a documented reason; never expose server-only credentials, tokens, or packages to browser or client bundles.
- **Fail closed & bound I/O**: Never swallow errors or report success on partial failure. Bound network, subprocess, and I/O calls with explicit timeouts; retry only idempotent operations with backoff; release temp files, locks, and connections explicitly.
- **Measure before optimizing**: Profile or benchmark before non-trivial performance optimizations; avoid speculative micro-optimizations that trade clarity for unmeasured gain.
- **Preserve compatibility**: Treat applied database migrations as append-only. Design public interfaces intentionally (observable behavior becomes a contract) and preserve public APIs, CLI flags, config formats, and IaC state addresses unless making an intentional breaking change with a migration path.
- **Clean deprecation**: When retiring code, workflows, or interfaces, verify zero active callers (`gh search code`) and remove old code, tests, and docs together.
- **Comments & evergreen docs**: Explain *why* (invariants and non-obvious tradeoffs), not *what*; prefer named constants over magic values. Describe the current system in present tense—omit timelines, personal attribution, editorial dates, and PR/commit narratives. Use Mermaid for diagrams when helpful, prefer long-form CLI flags in scripts and docs, and never embed local paths (`/Users/...`) or emojis in code or docs.
- **Keep docs aligned with changes**: Treat `README.md` (`## Stack`, `## Quick Start`, `## Project Structure`), `AGENTS.md`, `Makefile`, and affected CI workflows like tests—update them in the same PR whenever you add, remove, rename, or move top-level directories, entry points, runtime dependencies, public interfaces/commands, or repo-specific workflows. Keep `## Project Structure` focused on repo-specific source directories and entry points (omit standard org baseline files such as `.github/renovate.json`, `CODEOWNERS`, or boilerplate workflows unless repo-unique) so layout maps stay accurate and low-churn.

### Naming & Language Conventions

Apply these defaults to new code and tests while preserving platform- or API-required identifiers:

| Scope | Code & Files | Constants | Tests |
| :--- | :--- | :--- | :--- |
| **Python** ([PEP 8](https://peps.python.org/pep-0008/#naming-conventions)) | Short lowercase packages, `snake_case` modules/functions/vars, `PascalCase` classes | `UPPER_SNAKE_CASE` | `test_<subject>.py`, `test_<behavior>`, `Test<Subject>` |
| **Go** ([Effective Go](https://go.dev/doc/effective_go#names)) | Short lowercase packages matching dirs, `MixedCaps` / `mixedCaps`, lowercase files | `MixedCaps` / `mixedCaps` | `<subject>_test.go`, `Test<Behavior>`, `Benchmark<Behavior>`, `Fuzz<Invariant>` |
| **TS / JS** | `camelCase` symbols, `PascalCase` types/components, `kebab-case` files (`PascalCase` for UI components) | `UPPER_SNAKE_CASE` | `<subject>.test.<ext>` (or required runner suffix) |
| **Shell** | `kebab-case.sh`, `snake_case` functions/locals (never shadow commands) | `UPPER_SNAKE_CASE` | `<subject>-test.sh` |
| **Ruby** | `snake_case.rb` files/methods/vars, `PascalCase` classes/modules | `UPPER_SNAKE_CASE` | `test_<subject>.rb`, `test_<behavior>` |
| **Terraform & SQL** | Descriptive `snake_case`, standard TF filenames (`main.tf`, `variables.tf`, `outputs.tf`) | Descriptive `snake_case` | Platform-required migration names & test suites |

### Testing & Verification

- **Keep tests aligned & minimal**: Add or update tests with every behavior change, keep regression tests for bug fixes, and use the smallest test that proves the behavior (unit tests for logic, focused integration tests at real boundaries, E2E for critical user journeys).
- **Determinism & isolation**: Use synthetic fixtures, control time explicitly, avoid fixed sleeps, and stub external I/O when it is not the boundary under test.
- **Property-based tests**: Use [Hypothesis](https://hypothesis.readthedocs.io/en/latest/) (Python), [fast-check](https://fast-check.dev/docs/configuration/) (TS), or [`testing.F`](https://pkg.go.dev/testing#F) (Go) when invariants (round trips, idempotency, ordering) matter. Keep PR suites bounded and deterministic with checked-in seeds for minimized failures.
- **Meaningful coverage**: Aim for thorough line and branch coverage on critical paths, security boundaries, and data integrity. Explain unreachable paths rather than gaming coverage or weakening assertions.
- **Honest reporting**: When a check fails or cannot run, report the exact failure, what did and did not run, and the next fix path—never extrapolate green status from prior runs or partial checks.

### Dependencies, SemVer & Releases

- **Semantic versioning**: Tag releases as `vMAJOR.MINOR.PATCH` (`v0.0.1` initial default). Treat `0.x` minor bumps as potentially breaking; `>= 1.0` follows strict SemVer.
- **Toolchains & lockfiles**: Use each repository's pinned runtime files (`.nvmrc`, `.python-version`, `go.mod`, `.terraform-version`, `packageManager`) and locked installs (`uv sync --locked` / `uv run --locked`, `pnpm install --frozen-lockfile`, `npm ci`); commit lockfile updates (`uv.lock`, `pnpm-lock.yaml`, `package-lock.json`, `.terraform.lock.hcl`) whenever dependencies change.
- **Stable dependencies**: Keep direct dependencies stable, including dev and optional dependencies. The required `stable-releases` check reports but does not block new betas proven to be transitive by a supported dependency format. It still blocks other new prereleases and betas whose directness cannot be established.
- **Renovate policy**: Standardize on `.github/renovate.json` extending the org preset (`jae-labs/.github/default.json`) with unscheduled updates, grouped `minor-and-patch` PRs (`prConcurrentLimit: 5`), and SHA-pinned GitHub Actions. Native platform squash auto-merge applies to `>= 1.0` minor/patch updates, `0.x` patch updates, and `shared-workflows` digest updates (`jae-labs/.github` `@<sha> # main`) once consumer CI passes; majors, `0.x` minors, and security PRs require manual review. Native GitHub Dependabot Alerts remain enabled while Renovate opens security PRs (`dependabot_security_updates = false`). Agents must not manually merge or enable auto-merge on Renovate PRs without approval.
- **Releases**: Cut releases exclusively through repository release workflows (never ad-hoc local tags or manual uploads).

### Security, CI & Observability

- **Secrets hygiene**: Never commit credentials, private emails, or internal operational details to public repos; use CI secrets or Doppler (`doppler run -- ...`) for local runtime secrets, and keep server-only secrets out of client bundles.
- **Least-privilege CI**: Workflows use top-level `permissions: {}`, scoped per-job permissions, `timeout-minutes` on every runnable job, SHA-pinned third-party actions, and `concurrency.cancel-in-progress` restricted to `pull_request`. Keep repo-unique build, lint, and test logic in `Makefile` (`ci` target) rather than duplicating steps inline in `ci.yml`, and never add inline `gha-buildevents` steps (telemetry is centralized via `ci-telemetry.yml`). PR CI runs on `opened`, `synchronize`, and `reopened` and gates merges with fail-closed `CI Gate` (which rolls up `reusable-ci-security.yml`).
- **Observability**: Use structured logging with correlation IDs where runtime operations justify it; keep metric labels low-cardinality (never put user IDs, raw URLs, or error text in labels); never log secrets, tokens, or unredacted PII; keep telemetry non-blocking so observability outages never break core flows.

### Repo Baseline & Pull Requests

- **Consumer repo baseline**: `README.md`, `AGENTS.md` (synced org standards block plus repo-specific guidance), `Makefile` (`make ci`), `lefthook.yml`, `.gitignore`, `CODEOWNERS` (`* @jae-labs/maintainers`), `.markdownlint-cli2.yaml`, `.github/renovate.json`, `LICENSE`, and thin baseline workflows (`ci.yml`, `ci-telemetry.yml`, `advisories.yml`), unless a repository documents an intentional local exception.
- **Make targets**: Use `make ci` for the project's non-destructive local checks. Expose `make lint` for read-only checks, `make test` for non-interactive tests, `make fmt` for formatting and `make build` for artifacts where applicable. Use `make help` for larger command sets. Declare command targets `.PHONY`, propagate failures and omit placeholder targets. Keep project recipes local and provision system packages outside Make.
- **Local validation**: Run `lefthook install` once, then `make ci` (or the repo's documented verification command) and `lefthook run pre-commit` before opening a PR. Lint Markdown changes against `.markdownlint-cli2.yaml` (`npx --yes --package markdownlint-cli2@0.18.1 -- markdownlint-cli2 "**/*.md"`) and verify local documentation links.
- **Git hooks (`lefthook.yml`)**: Use `glob_matcher: doublestar` and scope code, build, and test hooks by path `glob` so docs-only edits stay fast while root Markdown files (`AGENTS.md`, `README.md`) remain linted.
- **Pull requests & GitHub**: Never commit directly to `main`; use `gh` CLI as the primary GitHub interface. Keep PRs focused, require passing `CI Gate`, squash-merge without bypassing branch protections, and let branches auto-delete on merge.

<!-- jae-labs:org-standards:end -->

---

## Mission

- Treat this repository as production infrastructure for JobPulse (frontend, Supabase schema/RLS, and Python scraper).
- Optimize for high performance, customizable dashboard layout, responsive hairline dark UI,
  and robust Supabase data synchronization.

## Maintainer Preferences

- Express regression guidance as behavior contracts linked to executable tests, without incident
  narratives or finding IDs. Preserve negative security tests and database invariants.
- Never reset developer data. Hosted schema and configuration changes remain separate from publishing source.

## Start Here

- Install dependencies and hooks: `pnpm install && pnpm run prepare`
- Start local development: `make dev` (or `pnpm run dev`)
  - Starts the local Supabase Docker stack and Vite using local URL/keys (no hosted `.env` needed).
  - Prompts to restore the newest `.backups/` snapshot when one exists.
- Use `make help` to discover local database, backup, and Storage commands.
- Use `pnpm run dev:hosted` only when intentionally developing against hosted Supabase credentials in `.env`.
- Full local completion gate: `make ci` or `make check` (`pnpm run check` is frontend-only).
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

Run `make ci` (alias `make check`) before completion. It runs frontend lint, TypeScript, Vitest/Node tests,
and the production build, plus scraper Ruff, Pyright, and pytest.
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

- Keep `App.tsx` lean and manage server state via TanStack Query hooks in `src/hooks/use-queries.ts`.
- Keep Supabase queries/mutations strongly typed via `src/types/database.types.ts` and `src/types/job.ts`.
- Consume all user-facing copy via `useTranslation().t` and format dates/numbers via `formatDate`/`formatNumber`.
- Use only `VITE_SUPABASE_*` publishable keys in frontend code; never expose service-role or privileged backend credentials.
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

- Do not commit `.backups/` (may contain production DB/Storage data).
- Keep company runtime datasets, SQLite sidecars, and AI caches in Git-ignored `.data/` (`services/scraper/src/jobpulse_scraper/paths.py`), never `.backups/`.
- Never let TypeScript and Python database types drift (`make db-types`).

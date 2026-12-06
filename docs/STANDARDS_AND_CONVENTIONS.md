# Engineering Standards & Conventions

Code quality standards and development conventions for JobPulse.

For the behavior-to-test matrix, security review steps and safe removal rules, read
[Regression Prevention](REGRESSION_PREVENTION.md). Its contracts apply to new features
and refactors as well as bug fixes.

## 1. Type Safety & Schema

- **No `any`**: Strictly type all interfaces, handlers, and database interactions.
- **Single Source of Truth**: Import types from `src/types/database.types.ts` (React)
  and `services/scraper/src/jobpulse_scraper/database/models.py` (Python scraper).
- **Schema Parity**: PostgreSQL schema in `supabase/migrations/` is the sole authority.
  Forward migrations must be immediately synchronized across both languages via
  `make db-types` (or `npm run db:types`). Zero drift is strictly enforced in CI.

## 2. Server State & Data Fetching

- **TanStack Query Only**: Manage server data via domain hooks exported through `src/hooks/useQueries.ts`. Do not use ad-hoc
  `useEffect` fetch loops.
- **Account Lifetime**: Reset view state per UID. Tenant query and mutation functions check session identity before and after asynchronous operations through `withActiveUser`. Never retain tenant placeholder data across query keys.
- **Cache Invalidation**: Mutations must invalidate query cache keys via the `queryKeys` factory.
- **Server Aggregation**: Delegate catalog filtering, sorting, and pagination to PostgreSQL stored procedures
  (`get_jobs_page`, `get_overview_metrics`).
- **One Matching Authority**: PostgreSQL compares matching inputs and enqueues profile/vector
  writes atomically. Do not reproduce its fingerprint rules or send an extra enqueue after every save.
  Explicit failed-work retry remains a caller-owned RPC.
- **Visible Failures**: Do not turn private export, mutation or inference failures into success-shaped
  fallback values. Search distinguishes loading, error/retry and empty results.

## 3. Localization (i18n)

- **No Hardcoded Strings**: All UI copy must consume translation keys via `useTranslation().t`.
- **Bundle Parity**: Maintain identical key sets in `src/locales/en/translation.json` and `src/locales/pt-BR/translation.json`.
- **Formatting**: Format dates and numbers using `formatDate` and `formatNumber` from `src/lib/i18n.ts`.

## 4. Design System & Accessibility

- **Design System First**: Use primitives from `@jae-labs/ui` (`Button`, `Card`, `TextField`, `Select`, `Pill`, `PageHeader`).
- **Semantic Tokens**: Style UI using `--ds-*` visual tokens or Tailwind `ds-*` classes. Do not use raw hex colors
  or one-off surface tints in views.
- **Separation**: `packages/ui/` must remain free of JobPulse domain types, Supabase clients, or translation hooks.
- **Chart Copy**: Keep tooltips data-focused; avoid repeated click instructions and redundant chart subtitles.
  The chart tooltip copy check runs as part of `npm run lint`.
- **WCAG 2.1 AA**:
  - Minimum 4.5:1 contrast for normal text; 3:1 for large text and interactive boundaries.
  - Visible keyboard focus rings (`ds-focus-ring`) must never be suppressed.
  - All interactive controls must be keyboard operable (`Tab`, `Enter`, `Space`).

## 5. Performance & Main-Thread Invariants

[Performance & Scalability](PERFORMANCE_AND_SCALABILITY.md) owns rendering, virtualization,
formatter caching and server-aggregation rules. Consult it before changing those paths.

## 6. Python & Scraper Service (`services/scraper/`)

- **Code Style & Formatting**: Enforced via Ruff (`pyproject.toml`). Line length is 120. Formatted with `uv run --locked ruff format` (or `make scrape-format`).
- **Linting Rules**: `E`, `F`, `I` (isort), `UP` (pyupgrade), `B` (flake8-bugbear). Verified via `make scrape-lint`.
- **Modular Provider Adapters**: Pure ATS and careers-board parsers live under `services/scraper/src/jobpulse_scraper/scrapers/parsers/`. Acquisition lives in typed adapters and provider workflows under `services/scraper/src/jobpulse_scraper/scrapers/`. Never bloat `listing.py` with inline parsing; use `listing.py` solely as a high-level dispatcher.
- **Provider Test Fixtures**: Every new provider adapter must include isolated unit tests with mock responses or fixture HTML in `services/scraper/tests/test_provider_adapters.py`.
- **Type Safety**: Strictly annotate function signatures and models. Use Pydantic v2 models
  generated from live Supabase schema (`database/models.py`).
- **Resilient Network I/O**: Network requests must use retry mechanisms (`retry_supabase`,
  `http_client.py` with fallback and backoff).
- **Security Boundary**: The scraper uses `SUPABASE_SERVICE_ROLE_KEY` to ingest opportunities.
  Never leak, import, or bundle service role logic into the frontend application.
- **Thread Safety**: Singletons and ML models must be synchronized across threads (`threading.Lock` / `threading.RLock`). Never share un-synchronized mutable state across worker threads.

## 7. Verification and Review

Follow the [required verification contract](../AGENTS.md#required-verification) for completion and
conditional domain gates. This guide explains the checks; the root contract owns which checks are required.

CI audits locked JavaScript/Python dependencies and scans repository history with a
checksum-verified Gitleaks release. Lefthook scans staged changes; CI remains mandatory
when hooks are skipped. TypeScript rejects unused locals and parameters; translation
lint validates static keys in both bundles, while dynamic keys need behavioral tests.

Diagnostics use `reportError` for sanitized production reporting and `warn` for
development-only messages. Source lint rejects telemetry imports and direct console
output outside their boundaries; never add exceptions to hide a security failure.
See [Error Tracking](ERROR_TRACKING_AND_MONITORING.md) for the reporting contract.

### Documentation and Git workflow

Follow [maintainer preferences](../AGENTS.md#maintainer-preferences). Guides and comments explain current
behavior, location, procedure and rationale. Update affected guides with code changes. Keep change history,
personal attribution, approval anecdotes, editorial dates and past PR/commit references out of maintained prose.

All code changes must go through a pull request with passing CI checks; merge only after CI passes.
Run required local checks before opening or updating a PR, and verify CI before merging. Applied database migrations remain immutable.
Use focused commit subjects that identify the behavior changed.

### CI gates

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on PRs to any branch
when opened, synchronized, reopened, marked ready, or edited; it also runs for merge groups,
on pushes to `main`, and on manual dispatch. PRs from forks or automation can require GitHub workflow approval; repository
settings and GitHub event restrictions still apply. Actions are pinned to commits; dependency
installation uses the committed lockfiles. Concurrency cancels older runs for the same workflow,
event and ref. CI validates workflows with a checksum-verified actionlint release.
The verification jobs feed the required `CI Gate` check (`repository-checks` job). On PRs and queued candidates, the
migration rehearsal and clean-schema tenant checks run in parallel on separate runners.
The differential security scan runs in parallel and feeds the same gate.

The code-quality, tenant, and scraper jobs send Honeycomb Buildevents to `gha-builds` when the `HONEYCOMB_API_KEY`
Actions secret is available; merge groups and runs without the secret skip telemetry. A telemetry
failure is visible in the Actions step but does not prevent the CI checks from running.

| CI job | Name | Verification |
| --- | --- | --- |
| `check` | Code Quality & Build Check | Workflow validation, history secret scan, JavaScript audit, lint, TypeScript, coverage tests, production build, Storybook build, browser accessibility/interaction coverage and pinned Linux visual tests |
| `tenant-isolation` | Tenant Isolation Guardrails | Disposable Supabase rebuild, migration lint, all SQL suites, crawl concurrency/recovery, TypeScript/Python schema parity, real account-deletion isolation |
| `scraper-check` | Scraper Quality & Tests | Ruff lint/format, Pyright, locked Python dependency audit, installed wheel verification, locked Playwright Chromium/system dependencies, pytest |
| `migration-rehearsal` | Migration Upgrade Rehearsal | PRs and merge groups; rejects edits to applied migration history and exercises new migrations against synthetic rows in an isolated DB-only project |
| `security-delta` | security-delta | PRs and merge groups; blocks newly introduced High/Critical findings or matching CISA KEV vulnerabilities, and fails if the scan cannot complete |
| `pr-security-advisory` | pr-security-advisory | Run the organization's advisory scans on PRs and merge groups |
| `pr-license-report` | pr-license-report | Inventory dependency licenses on PRs and merge groups |
| `workflow-audit` | workflow-audit | Run the offline Actions workflow audit |
| `codeql-result` | Verify CodeQL result | Require the managed CodeQL analysis on the exact PR revision |
| `codeql-delta` | CodeQL baseline comparison (${{ matrix.language }}) | Compare Actions, JavaScript and Python against the base; block new High/Critical findings |
| `dependency-review` | dependency-review | Reject new High/Critical dependencies when manifests change |
| `repository-checks` | CI Gate | Enforce the expected job results for each event; missing, failed, cancelled or unexpectedly skipped checks block merge |
| `publish-coverage` | Publish coverage badge | Advisory Codecov upload of the frontend and browser UI LCOV reports after successful pushes to `main`; skipped on PRs and merge groups |

CI resets its disposable stack. Local checks never reset a developer database.
Migration lint is part of Tenant Isolation Guardrails. GitHub settings are configured outside the workflow;
do not assume the workflow enforces branch protection. See [Release and recovery](RELEASE_AND_RECOVERY.md).

Dependabot uses the `npm` ecosystem for the pnpm workspace and `uv` for the scraper's
`pyproject.toml` and `uv.lock`. CI verifies the Python lock with `uv lock --check` and
installs JavaScript dependencies with `pnpm install --frozen-lockfile`. If a Python
update produces a stale lock, run `uv lock` in `services/scraper` and commit the
reviewed lockfile; Dependabot's uv support has limitations and can fail to resolve an update.

Keep dependency audits enabled. `pnpm-workspace.yaml` pins patched transitive
versions when an upstream dependency still resolves a vulnerable release.

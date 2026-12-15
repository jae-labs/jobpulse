.DEFAULT_GOAL := help

SCRAPER = cd services/scraper && node ../../scripts/ops/run-scraper.mjs $@ uv
SCRAPER_RUN = $(SCRAPER) run --locked

.PHONY: lint test fmt build scrape-package scrape-enqueue scrape-worker scrape-history scrape-pilot
.PHONY: help dev storybook stop db-start db-reset db-restore db-status db-benchmark dump storage-export storage-import backup db-types check ci
.PHONY: scrape scrape-test scrape-core scrape-boards scrape-list-boards scrape-backfill scrape-backfill-employers scrape-descriptions scrape-description-audit scrape-validate scrape-harvest scrape-sniff
.PHONY: scrape-import-boards scrape-discover-boards scrape-harvest-ats scrape-backfill-board-employers scrape-research-employers scrape-enrich-employers scrape-verify-locations scrape-enrich-offices scrape-enrich-ai
.PHONY: scrape-lint scrape-format scrape-unit scrape-typecheck scrape-request-audit

help: ## Show available development commands.
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*##/ {printf "  %-32s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

dev: ## Start local Supabase stack, Edge Function, and Vite development server.
	pnpm run dev

storybook: ## Start the UI component catalog on http://localhost:6006.
	pnpm run storybook

stop: ## Stop the local Supabase stack.
	pnpm run db:stop

db-start: ## Start the local Supabase stack only (without Vite).
	pnpm run db:start

db-reset: ## Reset and seed the local Supabase database.
	pnpm run db:reset

db-restore: ## Restore a local backup; set BACKUP=.backups/jobpulse-<timestamp>.
	@test -n "$(BACKUP)" || (echo "Set BACKUP to a directory under .backups." >&2; exit 2)
	bash scripts/ops/restore-local-backup.sh "$(BACKUP)"

db-status: ## Show local Supabase URLs and keys.
	pnpm run db:status

db-benchmark: ## Run synthetic capacity probes; set PROJECT=jobpulse-benchmark.
	@test -n "$(PROJECT)" || (echo "Set PROJECT to a disposable jobpulse-benchmark project." >&2; exit 2)
	node scripts/ops/benchmark-database.mjs "$(PROJECT)"

dump: ## Save a full logical backup of the linked production database.
	node scripts/ops/backup-database.mjs

storage-export: ## Download every linked-project Storage bucket.
	bash scripts/ops/export-storage.sh

storage-import: ## Import exported Storage files locally; set BACKUP=.backups/jobpulse-<timestamp>.
	@test -n "$(BACKUP)" || (echo "Set BACKUP to a directory under .backups." >&2; exit 2)
	bash scripts/ops/import-storage.sh "$(BACKUP)"

backup: ## Save the linked production database and every Storage bucket.
	bash scripts/ops/backup-production.sh

scrape: ## Process due durable work and queue eligible sources; successful and failed sources wait six hours.
	@$(SCRAPER_RUN) python app.py --auto $(ARGS)

.PHONY: scrape-report
scrape-report: ## Compare durable source metrics; ARGS='--employer "Company"' filters a company.
	@$(SCRAPER_RUN) python app.py --crawl-report $(ARGS)

scrape-test: ## Test scraping a specific employer; set NAME="Employer Name".
	@test -n "$(NAME)" || (echo "Set NAME='Employer Name'." >&2; exit 2)
	@$(SCRAPER_RUN) python app.py --employer "$(NAME)" $(ARGS)

scrape-core: ## Crawl specialized employer and aggregator feeds only.
	@$(SCRAPER_RUN) python app.py --core-only $(ARGS)

scrape-boards: ## Crawl enabled database boards only; ARGS="--limit 50" bounds targets.
	@$(SCRAPER_RUN) python app.py --no-core $(ARGS)

scrape-list-boards: ## List live catalog targets, including disabled boards; no writes.
	@$(SCRAPER_RUN) python app.py --list-boards $(ARGS)

scrape-import-boards: ## Preview YAML board import; ARGS="--apply" persists reviewed changes.
	@$(SCRAPER_RUN) python tools/import_boards.py $(ARGS)

scrape-discover-boards: ## Preview board discovery; ARGS="--source jobs --apply" persists candidates.
	@$(SCRAPER_RUN) python tools/discover_boards.py $(ARGS)

scrape-harvest-ats: ## Preview ATS discovery from company websites; ARGS="--limit 50 --apply" persists.
	@$(SCRAPER_RUN) python tools/harvest_ats.py $(ARGS)

scrape-backfill-board-employers: ## Preview board/employer links; ARGS="--apply --create" permits new employers.
	@$(SCRAPER_RUN) python tools/backfill_board_employers.py $(ARGS)

scrape-backfill: ## Generate missing vectors for existing jobs without crawling.
	@$(SCRAPER_RUN) python app.py --backfill-embeddings $(ARGS)

scrape-backfill-employers: ## Preview employer links; set ARGS="--apply --limit 100" to persist.
	@$(SCRAPER_RUN) python tools/backfill_employers.py $(ARGS)

scrape-descriptions: ## Preview catalog body repairs; reports in .backups; set ARGS="--apply" to write.
	@$(SCRAPER_RUN) python tools/repair_descriptions.py --report ../../.backups/descriptions.csv $(ARGS)

scrape-description-audit: ## Read-only body coverage; CSV and summary reports in .backups.
	@$(SCRAPER_RUN) python tools/audit_descriptions.py --report ../../.backups/description-audit.csv --summary ../../.backups/description-audit.json $(ARGS)

scrape-validate: ## Validate websites.yaml configuration.
	@$(SCRAPER_RUN) python app.py --validate-config $(ARGS)

scrape-request-audit: ## Preview bounded source audit; ARGS="--run --apply" sends requests and saves observations.
	@$(SCRAPER_RUN) python tools/probe_request_limits.py $(ARGS)

scrape-harvest: ## Probe candidate ATS URLs; supply ARGS="--seeds PATH"; add --apply to persist.
	@$(SCRAPER_RUN) python tools/harvest_boards.py $(ARGS)

scrape-sniff: ## Sniff underlying ATS platforms from generic career URLs; set ARGS="--apply" to persist.
	@$(SCRAPER_RUN) python tools/sniff_ats.py $(ARGS)

scrape-research-employers: ## Research public company evidence; proposals only, report in .backups.
	@$(SCRAPER_RUN) python tools/research_employers.py --report ../../.backups/employer-research.json $(ARGS)

scrape-enrich-employers: ## Preview up to 100 employers; ARGS="--apply --limit 50" persists, report in .backups.
	@$(SCRAPER_RUN) python tools/enrich_employers.py --limit 100 --report ../../.backups/employer-enrichment.csv $(ARGS)

scrape-verify-locations: ## Preview vacancy geocoding; ARGS="--apply --limit 100" persists, report in .backups.
	@$(SCRAPER_RUN) python tools/verify_job_locations.py --report ../../.backups/job-locations.json $(ARGS)

scrape-enrich-offices: ## Preview company office research; set ARGS="--apply --report /tmp/offices.json" to save.
	@$(SCRAPER_RUN) python tools/enrich_offices.py --report ../../.backups/employer-offices-report.json $(ARGS)

scrape-enrich-ai: scrape-company-research ## Alias for the complete company research workflow.

scrape-package: ## Build and verify the installed scraper wheel.
	@mkdir -p .backups/scraper-dist
	@$(SCRAPER) build --wheel --out-dir ../../.backups/scraper-dist > ../../.backups/scraper-dist/build.log 2>&1
	@$(SCRAPER_RUN) python tools/verify_wheel.py ../../.backups/scraper-dist

scrape-enqueue: ## Queue configured crawl targets durably.
	@$(SCRAPER_RUN) python app.py --enqueue $(ARGS)

scrape-worker: ## Process a bounded set of durable source/detail/vector tasks.
	@$(SCRAPER_RUN) python app.py --worker $(ARGS)

scrape-history: ## Inspect bounded public-source transport observations.
	@$(SCRAPER_RUN) python app.py --request-history $(ARGS)

scrape-pilot: ## Compare Scrapy and composed execution on synthetic sources.
	@$(SCRAPER_RUN) --group pilot python tools/pilot_scrapy.py

scrape-lint: ## Run ruff lint & format check on scraper code.
	@$(SCRAPER_RUN) ruff check .
	@$(SCRAPER_RUN) ruff format --check .

scrape-format: ## Auto-format and fix lint issues in scraper code.
	@$(SCRAPER_RUN) ruff format .
	@$(SCRAPER_RUN) ruff check --fix .

scrape-unit: ## Run scraper unit tests with pytest.
	@$(SCRAPER_RUN) pytest

scrape-typecheck: ## Check scraper types with Pyright.
	@$(SCRAPER_RUN) pyright

db-types: ## Generate TypeScript and Python types from local Supabase schema.
	pnpm run db:types

lint: scrape-lint scrape-typecheck ## Check frontend and scraper lint and types.
	pnpm run lint
	pnpm run typecheck

test: scrape-unit ## Run scraper, frontend, UI unit and Node tests.
	pnpm run test

fmt: scrape-format ## Format and fix scraper code with Ruff.

build: scrape-package ## Build the frontend and verify the scraper wheel.
	pnpm run build

ci: lint test ## Run local checks and build the frontend.
	pnpm run build

check: ci ## Run the local quality gate.

.PHONY: scrape-company-index scrape-company-pilot
scrape-company-index: ## Download and index CRO and Irish Overture snapshots locally under ignored .data.
	@$(SCRAPER_RUN) --group company-index python tools/company_index.py refresh $(ARGS)

scrape-company-pilot: ## Review-only coverage report for 200 catalog employers; no database writes.
	@$(SCRAPER_RUN) --group company-index python tools/company_index.py pilot $(ARGS)

.PHONY: scrape-company-review
scrape-company-review: ## Compare exact company candidates through agy using cited public evidence; no writes.
	@$(SCRAPER_RUN) python tools/review_company_matches.py $(ARGS)

.PHONY: scrape-verify-availability
scrape-verify-availability: ## Verify up to ten public postings; ARGS='--apply' saves availability evidence.
	@$(SCRAPER_RUN) python tools/verify_availability.py $(ARGS)

.PHONY: scrape-company-research
scrape-company-research: ## Research up to 50,000 eligible employers in batches of five; cached results skip; no catalog writes.
	$(SCRAPER_RUN) --group company-index python tools/research_companies.py $(ARGS)

.PHONY: scrape-company-benchmark
scrape-company-benchmark: ## Compare free OpenCode Go and Gemini on 32 synthetic identity cases; no catalog writes.
	$(SCRAPER_RUN) python tools/benchmark_company_models.py $(ARGS)

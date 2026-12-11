"""Vacancy ingestion and isolated post-scrape orchestration contracts."""

from unittest.mock import Mock

import pytest

from jobpulse_scraper.pipeline import runner
from jobpulse_scraper.scrapers.generic.crawler import EmployerSyncResult, ScrapeOutcome


def test_synchronize_runs_ingestion_once(monkeypatch) -> None:
    scrape = Mock(return_value={"added": 4})
    monkeypatch.setattr(runner, "_scrape", scrape)
    assert runner.synchronize(employer="Example") == {"added": 4}
    scrape.assert_called_once_with("Example", None, True, False, False)


def test_targeted_watchlist_preserves_partial_counts_and_reports_incomplete(monkeypatch):
    monkeypatch.setattr(runner, "get_core_scrapers", lambda: [])
    monkeypatch.setattr(runner, "find_core_scraper_by_name", lambda name: None)
    monkeypatch.setattr(
        runner, "get_employers_tuples", lambda: [("Synthetic", "General", 50, "https://example.invalid")]
    )
    monkeypatch.setattr(
        runner,
        "sync_single_employer",
        lambda *args: EmployerSyncResult(
            added=2,
            opportunities_found=3,
            discovered_url="https://example.invalid",
            message="Incomplete",
            outcome=ScrapeOutcome.FAILED,
            detail="Synthetic failure",
            failed_writes=1,
            vectors_pending=2,
        ),
    )
    result = runner.synchronize(employer="Synthetic")
    assert result["status"] == "incomplete"
    assert result["persisted"] == 2 and result["failed_sources"] == 1
    assert result["failed_writes"] == 1 and result["vectors_pending"] == 2


def test_partial_source_failure_does_not_prune_catalog(monkeypatch) -> None:
    def unavailable():
        raise RuntimeError("synthetic source outage")

    monkeypatch.setattr(
        runner, "get_core_scrapers", lambda: [(unavailable, "Synthetic", "https://example.invalid", "test")]
    )
    monkeypatch.setattr(runner, "update_source_status", Mock())
    monkeypatch.setattr(runner, "update_employer_status", Mock())
    monkeypatch.setattr(runner, "log_scraper_event", Mock())
    monkeypatch.setattr(runner, "deduplicate_database_jobs", lambda: {})
    monkeypatch.setattr(runner, "refresh_catalog_stats", Mock())
    result = runner.synchronize(core_only=True)
    assert result["added"] == 0
    assert result["prune_stats"] == {}
    assert "existing results retained" in result["messages"][0]


def test_post_scrape_location_verification_is_bounded_and_preserves_ingestion(monkeypatch):
    from jobpulse_scraper.pipeline import employer_offices, job_locations

    monkeypatch.setattr(employer_offices, "enrich_offices", Mock(return_value={"found": 0}))
    monkeypatch.setenv("GEOAPIFY_API_KEY", "synthetic-key")
    monkeypatch.setattr(runner, "_scrape", Mock(return_value={"added": 4}))
    verifier = Mock(return_value={"verified": 3})
    monkeypatch.setattr(job_locations, "verify_catalog_locations", verifier)
    assert runner.synchronize()["locations"] == {"verified": 3}
    verifier.assert_called_once_with(apply=True, limit=100)
    verifier.side_effect = RuntimeError("Synthetic provider failure")
    monkeypatch.setattr(runner, "log_scraper_event", Mock())
    result = runner.synchronize()
    assert result["added"] == 4 and result["locations"]["failed"] == 1


def test_synchronize_reloads_catalog_for_every_run(monkeypatch):
    from unittest.mock import Mock

    refresh = Mock()
    monkeypatch.setattr(runner, "clear_board_cache", refresh)
    monkeypatch.setattr(runner, "_scrape", lambda *args: {})
    monkeypatch.delenv("GEOAPIFY_API_KEY", raising=False)
    runner.synchronize()
    runner.synchronize()
    assert refresh.call_count == 2


def test_new_core_sources_propagate_request_failure(monkeypatch):
    import pytest

    from jobpulse_scraper.database.repository import IngestionIncompleteError
    from jobpulse_scraper.scrapers.core import fourdayweek, google, jobsireland, jobstash

    def unavailable(url):
        raise OSError("Listing unavailable")

    for module in (fourdayweek, google, jobsireland, jobstash):
        monkeypatch.setattr(module, "fetch_page", unavailable)
        status = Mock()
        monkeypatch.setattr(module, "update_source_status", status)
        with pytest.raises(IngestionIncompleteError):
            getattr(module, "sync_" + module.__name__.rsplit(".", 1)[-1])()
        assert status.call_args.args[1] == "Failed"


@pytest.mark.parametrize("module_name,sync_name", [("housing_agency", "sync_housing_agency"), ("kerry", "sync_kerry")])
def test_empty_core_crawl_does_not_delete_filtered_catalog_rows(monkeypatch, module_name, sync_name):
    import importlib
    from unittest.mock import MagicMock

    from jobpulse_scraper.database import repository

    module = importlib.import_module("jobpulse_scraper.scrapers.core." + module_name)
    client = MagicMock()
    monkeypatch.setattr(repository, "get_supabase", lambda: client)
    if module_name == "housing_agency":
        monkeypatch.setattr(module, "fetch_page", lambda _: "<html>No current opportunities</html>")
    else:
        monkeypatch.setattr(module, "with_browser", lambda _: [])
    result = getattr(module, sync_name)()
    assert result.result.persisted == 0
    client.table.return_value.delete.assert_not_called()


def test_targeted_source_distinguishes_discovered_from_newly_persisted(monkeypatch):
    from jobpulse_scraper.contracts import SyncReport

    source = "Example Careers"
    url = "https://careers.example.invalid"
    core = (lambda: SyncReport(0, "Example Careers: already current", found=3), source, url, "test")
    monkeypatch.setattr(runner, "get_core_scrapers", lambda: [core])
    monkeypatch.setattr(runner, "find_core_scraper_by_name", Mock(return_value=core))
    statuses = Mock()
    monkeypatch.setattr(runner, "update_employer_status", statuses)
    fallback = Mock(side_effect=AssertionError("Known source must not search the database"))
    monkeypatch.setattr(runner, "get_employer", fallback)
    monkeypatch.setattr(runner, "log_scraper_event", Mock())

    result = runner.synchronize(employer=source)

    assert (result["status"], result["persisted"], result["failed_sources"]) == ("complete", 0, 0)
    assert result["outcomes"] == [
        {
            "employer": source,
            "outcome": "synced",
            "added": 0,
            "persisted": 0,
            "opportunities_found": 3,
            "url": url,
        }
    ]
    statuses.assert_called_once_with(name=source, status="Synced", opportunities_found=3, discovered_jobs_url=url)
    fallback.assert_not_called()


def test_targeted_source_reports_retained_partial_ingestion_for_retry(monkeypatch):
    from jobpulse_scraper.database.ingestion import IngestionIncompleteError

    source = "Example Careers"
    url = "https://careers.example.invalid"
    sync = Mock(side_effect=IngestionIncompleteError(persisted=4, failed=2, vectors_pending=1))
    core = (sync, source, url, "test")
    monkeypatch.setattr(runner, "get_core_scrapers", lambda: [core])
    monkeypatch.setattr(runner, "find_core_scraper_by_name", Mock(return_value=core))
    set_source_status = Mock()
    set_employer_status = Mock()
    monkeypatch.setattr(runner, "update_source_status", set_source_status)
    monkeypatch.setattr(runner, "update_employer_status", set_employer_status)
    monkeypatch.setattr(runner, "log_scraper_event", Mock())

    result = runner.synchronize(employer=source)

    assert result["status"] == "incomplete"
    assert (result["persisted"], result["failed_writes"], result["vectors_pending"], result["failed_sources"]) == (
        4,
        2,
        1,
        1,
    )
    (outcome,) = result["outcomes"]
    assert (outcome["outcome"], outcome["persisted"], outcome["url"]) == ("failed", 4, url)
    assert set_source_status.call_args.args[:2] == (source, "Unavailable")
    set_employer_status.assert_called_once_with(source, "Unavailable", opportunities_found=0, discovered_jobs_url=url)


def test_quick_sync_continues_to_priority_watchlist_after_partial_core_write(monkeypatch):
    from jobpulse_scraper.contracts import SyncReport
    from jobpulse_scraper.database.ingestion import IngestionIncompleteError

    completed = Mock(return_value=SyncReport(2, "Example Active: persisted", found=5))
    partial = Mock(side_effect=IngestionIncompleteError(persisted=3, failed=1, vectors_pending=2))
    empty = Mock(return_value=SyncReport(0, "Example Empty: no jobs", found=0))
    cores = [
        (completed, "Example Active", "https://active.example.invalid", "test"),
        (partial, "Example Partial", "https://partial.example.invalid", "test"),
        (empty, "Example Empty", "https://empty.example.invalid", "test"),
    ]
    watchlist = [(f"Watchlist {i}", "General", i, f"https://watch-{i}.example.invalid") for i in range(25)]
    watchlist.append(("Example Active", "General", 999, "https://active.example.invalid"))
    fake_watchlist_result = EmployerSyncResult(
        added=4,
        opportunities_found=6,
        discovered_url=watchlist[24][3],
        message="Watchlist 24: synced",
        outcome=ScrapeOutcome.SYNCED,
        detail="Synthetic results",
    )
    empty_watchlist = [
        (
            name,
            EmployerSyncResult(
                added=0,
                opportunities_found=0,
                discovered_url=url,
                message="No current vacancies",
                outcome=ScrapeOutcome.EMPTY,
                detail="Synthetic empty listing",
            ),
        )
        for name, _, _, url in watchlist[23:4:-1]
    ]
    run_watchlist = Mock(return_value=(4, [("Watchlist 24", fake_watchlist_result), *empty_watchlist]))
    set_source_status = Mock()
    set_employer_status = Mock()
    maintenance = Mock(side_effect=RuntimeError("Synthetic deduplication outage"))
    refresh = Mock()
    monkeypatch.setattr(runner, "get_core_scrapers", lambda: cores)
    monkeypatch.setattr(runner, "get_employers_tuples", Mock(return_value=watchlist))
    monkeypatch.setattr(runner, "sync_watchlist_employers", run_watchlist)
    monkeypatch.setattr(runner, "update_source_status", set_source_status)
    monkeypatch.setattr(runner, "update_employer_status", set_employer_status)
    monkeypatch.setattr(runner, "log_scraper_event", Mock())
    monkeypatch.setattr(runner, "deduplicate_database_jobs", maintenance)
    monkeypatch.setattr(runner, "refresh_catalog_stats", refresh)

    result = runner.synchronize(full=False)

    run_watchlist.assert_called_once_with(watchlist[24:4:-1], max_workers=8)
    assert result["scraped_employers"] == 23
    assert (result["status"], result["persisted"], result["failed_sources"]) == ("incomplete", 9, 1)
    assert (result["failed_writes"], result["vectors_pending"]) == (1, 2)
    assert [(row["employer"], row["outcome"], row["persisted"]) for row in result["outcomes"]] == [
        ("Example Active", "synced", 2),
        ("Example Partial", "failed", 3),
        ("Example Empty", "empty", 0),
        ("Watchlist 24", "synced", 4),
        *((name, "empty", 0) for name, _ in empty_watchlist),
    ]
    assert set_source_status.call_args.args[:2] == ("Example Partial", "Unavailable")
    assert set_employer_status.call_args.kwargs["status"] == "Monitored"
    assert set_employer_status.call_args.kwargs["opportunities_found"] == 0
    maintenance.assert_called_once_with()
    refresh.assert_called_once_with()


def test_unknown_target_is_unsupported_rather_than_an_empty_success(monkeypatch):
    monkeypatch.setattr(runner, "get_core_scrapers", lambda: [])
    monkeypatch.setattr(runner, "find_core_scraper_by_name", Mock(return_value=None))
    monkeypatch.setattr(runner, "get_employers_tuples", lambda: [])
    lookup = Mock(return_value=None)
    monkeypatch.setattr(runner, "get_employer", lookup)
    scrape = Mock()
    monkeypatch.setattr(runner, "sync_single_employer", scrape)
    monkeypatch.setattr(runner, "log_scraper_event", Mock())

    result = runner.synchronize(employer="Synthetic Missing Employer")

    lookup.assert_called_once_with("Synthetic Missing Employer")
    scrape.assert_not_called()
    assert (result["status"], result["persisted"], result["failed_sources"], result["scraped_employers"]) == (
        "incomplete",
        0,
        1,
        0,
    )
    assert result["outcomes"] == [{"employer": "Synthetic Missing Employer", "outcome": "unsupported"}]

"""Contract tests for the vacancy location verification command."""

import json
from types import SimpleNamespace
from unittest.mock import Mock

from jobpulse_scraper.pipeline import job_locations
from jobpulse_scraper.pipeline.company_research import ResearchError

SYNTHETIC_KEY = "test-geocoding-key"


def vacancy(job_id, location, previous=None):
    return {"id": job_id, "location": location, "location_verification": previous}


def verified_result():
    return {
        "results": [
            {
                "lat": 51.9,
                "lon": -8.5,
                "rank": {"confidence": 0.94},
                "result_type": "city",
                "formatted": "Example City, Ireland",
            }
        ],
    }


def isolate_catalog(monkeypatch, rows, geocode, *, writes=None):
    client = Mock()
    query = client.table.return_value.select.return_value.order.return_value.limit.return_value
    query.execute.return_value = SimpleNamespace(data=rows[:500])
    query.gt.return_value.execute.return_value = SimpleNamespace(data=rows[500:])

    def persist(name, payload):
        if writes is None:
            raise AssertionError("Preview must not write location verification")
        assert name == "apply_job_location_verifications"
        return Mock(execute=Mock(return_value=SimpleNamespace(data=writes(payload["p_records"]))))

    client.rpc.side_effect = persist
    provider = Mock()
    provider.get.side_effect = geocode
    monkeypatch.setattr(job_locations, "get_supabase", lambda: client)
    monkeypatch.setattr(job_locations, "ResearchClient", lambda _cache, _http: provider)
    monkeypatch.setenv("GEOAPIFY_API_KEY", SYNTHETIC_KEY)
    return client, query, provider


def test_preview_pages_past_current_evidence_rechecks_changed_location_and_never_writes(monkeypatch, tmp_path):
    current = {"location": "Example City, Ireland", "status": "verified"}
    rows = [vacancy(i, current["location"], current) for i in range(1, 501)]
    rows.extend(
        [
            vacancy(501, "Cork, Ireland", current),
            vacancy(502, "Worldwide remote"),
            vacancy(503, "Galway, Ireland"),
        ]
    )
    _, query, provider = isolate_catalog(monkeypatch, rows, lambda _url, _params: verified_result())
    report = tmp_path / "output" / "preview.json"

    counts = job_locations.verify_catalog_locations(limit=2, report=report)

    query.gt.assert_called_once_with("id", 500)
    provider.get.assert_called_once_with(
        job_locations.GEOAPIFY_API,
        {
            "text": "Cork, Ireland",
            "format": "json",
            "limit": "2",
            "apiKey": SYNTHETIC_KEY,
            "filter": "countrycode:ie",
        },
    )
    assert counts == {
        "checked": 2,
        "verified": 1,
        "remote": 1,
        "unresolved": 0,
        "ambiguous": 0,
        "failed": 0,
        "updated": 0,
        "conflicts": 0,
    }
    raw_report = report.read_text()
    assert SYNTHETIC_KEY not in raw_report
    saved = json.loads(raw_report)
    assert saved["counts"] == counts
    local, remote = saved["records"]
    assert (local["id"], local["location"], local["status"]) == (501, "Cork, Ireland", "verified")
    assert (local["latitude"], local["longitude"], local["precision"]) == (51.9, -8.5, "city")
    assert (remote["id"], remote["location"], remote["status"]) == (502, "Worldwide remote", "remote")
    assert {"latitude", "longitude"}.isdisjoint(remote)


def test_apply_flushes_full_batch_and_tail_without_losing_conflict_counts(monkeypatch, tmp_path):
    rows = [vacancy(i, "Worldwide remote") for i in range(1, 102)]
    batches = []

    def store(records):
        batches.append([record["id"] for record in records])
        assert all(record["status"] == "remote" for record in records)
        return {"updated": len(records) - 1, "conflicts": 1}

    _, _, provider = isolate_catalog(monkeypatch, rows, None, writes=store)
    report = tmp_path / "apply.json"

    counts = job_locations.verify_catalog_locations(apply=True, limit=101, report=report)

    assert batches == [list(range(1, 101)), [101]]
    assert (counts["checked"], counts["remote"], counts["updated"], counts["conflicts"]) == (101, 101, 99, 2)
    progress = [json.loads(line) for line in report.with_suffix(".jsonl").read_text().splitlines()]
    assert [record["id"] for record in progress] == list(range(1, 101))
    assert json.loads(report.read_text())["records"][-1]["id"] == 101
    provider.get.assert_not_called()


def test_apply_stops_after_five_provider_failures_without_persisting_failed_rows(monkeypatch, tmp_path):
    rows = [vacancy(1, "Worldwide remote")]
    rows.extend(vacancy(i, f"Synthetic City {i}, Ireland") for i in range(2, 9))
    applied = []

    def unavailable(_url, _params):
        raise ResearchError("Synthetic provider outage")

    def store(records):
        applied.extend(record["id"] for record in records)
        return {"updated": len(records), "conflicts": 0}

    _, _, provider = isolate_catalog(monkeypatch, rows, unavailable, writes=store)
    report = tmp_path / "outage.json"

    counts = job_locations.verify_catalog_locations(apply=True, limit=8, report=report)

    assert applied == [1]
    assert (counts["checked"], counts["remote"], counts["failed"], counts["updated"]) == (6, 1, 5, 1)
    assert [call.args[1]["text"] for call in provider.get.call_args_list] == [
        f"Synthetic City {i}, Ireland" for i in range(2, 7)
    ]
    failed = json.loads(report.read_text())["records"][1:]
    assert failed == [{"id": i, "status": "provider_failed"} for i in range(2, 7)]

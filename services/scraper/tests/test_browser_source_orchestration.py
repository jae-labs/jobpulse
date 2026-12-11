"""Browser-backed vacancy sources use explicit scope and retain stored data on outages."""

import asyncio
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, Mock
from urllib.parse import parse_qs, urlsplit

import pytest

from jobpulse_scraper.database.ingestion import IngestionIncompleteError
from jobpulse_scraper.scrapers.core import allianz, corehr, ida, intel


def test_intel_queries_ireland_facets_then_records_only_supported_posts(monkeypatch):
    unfiltered = {
        "facets": [
            {
                "facetParameter": "workerSubType",
                "values": [{"descriptor": "Intern", "id": "intern"}, {"descriptor": "Regular", "id": "regular"}],
            },
            {
                "facetParameter": "locationMainGroup",
                "values": [
                    {
                        "values": [
                            {"descriptor": "Ireland, Leixlip", "id": "ie-leixlip"},
                            {"descriptor": "France, Paris", "id": "fr-paris"},
                            {"descriptor": "Ireland, Shannon", "id": "ie-shannon"},
                        ]
                    }
                ],
            },
        ],
    }
    regional = {
        "jobPostings": [
            {
                "title": "Synthetic Integration Engineer",
                "locationsText": "Ireland, Leixlip",
                "externalPath": "/job/example/REQ_101",
                "postedOn": "Posted today",
                "bulletFields": ["REQ_101"],
            },
            {"title": "Synthetic Intern", "locationsText": "Ireland, Leixlip"},
            {"title": "Synthetic Staff Engineer", "locationsText": "France, Paris"},
        ]
    }
    page = Mock(goto=AsyncMock(), evaluate=AsyncMock(side_effect=[unfiltered, regional]))
    monkeypatch.setattr(intel, "with_browser", lambda search: asyncio.run(search(page)))
    save = Mock(return_value=0)
    status = Mock()
    monkeypatch.setattr(intel, "save_jobs_batch", save)
    monkeypatch.setattr(intel, "update_source_status", status)

    result = intel.sync_intel()

    page.goto.assert_awaited_once_with(intel.INTEL_CAREERS_URL, wait_until="domcontentloaded")
    requests = [call.args[1] for call in page.evaluate.await_args_list]
    assert requests == [
        {
            "url": intel.INTEL_JOBS_URL,
            "payload": {"limit": 20, "offset": 0, "searchText": "", "appliedFacets": {}},
        },
        {
            "url": intel.INTEL_JOBS_URL,
            "payload": {
                "limit": 20,
                "offset": 0,
                "searchText": "",
                "appliedFacets": {"locations": ["ie-leixlip", "ie-shannon"], "workerSubType": ["regular"]},
            },
        },
    ]
    save.assert_called_once()
    (job,) = save.call_args.args[0]
    assert save.call_args.kwargs == {"enrich": True}
    assert (job["title"], job["location"], job["url"]) == (
        "Synthetic Integration Engineer",
        "Ireland, Leixlip",
        f"{intel.INTEL_CAREERS_URL}/job/example/REQ_101",
    )
    assert "REQ_101" in job["description"]
    assert (result.result.found, result.result.persisted) == (1, 0)
    assert status.call_args.args[1] == "Synced"
    assert status.call_args.kwargs["opportunities_found"] == 1


@pytest.mark.parametrize(
    ("module", "sync", "source"),
    [
        (allianz, allianz.sync_allianz, "Allianz Ireland"),
        (ida, ida.sync_ida, "IDA Ireland"),
    ],
)
def test_browser_outage_is_not_treated_as_an_empty_listing(monkeypatch, module, sync, source):
    failure = TimeoutError("Synthetic browser deadline")
    save, source_status, employer_status = Mock(), Mock(), Mock()
    monkeypatch.setattr(module, "with_browser", Mock(side_effect=failure))
    monkeypatch.setattr(module, "save_jobs_batch", save)
    monkeypatch.setattr(module, "update_source_status", source_status)
    monkeypatch.setattr(module, "update_employer_status", employer_status)

    with pytest.raises(IngestionIncompleteError) as outcome:
        sync()

    assert outcome.value.__cause__ is failure
    assert (outcome.value.persisted, outcome.value.failed, outcome.value.vectors_pending) == (0, 0, 0)
    assert source_status.call_args.args[:2] == (source, "Unavailable")
    assert "existing vacancies retained" in source_status.call_args.args[2]
    employer_status.assert_called_once_with(source, "Unavailable")
    save.assert_not_called()


def test_corehr_stops_at_repeated_result_page_and_keeps_each_vacancy_reference(monkeypatch):
    def result_row(reference, title, department):
        return f"""
            <td class="erq_searchv4_result_row">
            <div><p>Maintain synthetic equipment.</p>
              <a href="javascript:viewTheJobSpec('{reference}')" class="erq_searchv4_big_anchor">{title}</a>
            </div>
            <table><tr><td>Department : </td><td class="erq_searchv4_heading5_text">{department}</td></tr></table>
            </td>
        """

    first = result_row(501, "Synthetic Lab Engineer (Fixed Term)", "Example Labs")
    second = result_row(502, "Synthetic Clinical Engineer (Permanent)", "Example Research")
    repeated = result_row(502, "Repeated vacancy (Permanent)", "Example Research")
    selector = Mock(count=AsyncMock(return_value=1), select_option=AsyncMock())
    form = Mock(locator=Mock(return_value=selector), evaluate=AsyncMock())
    result_cell = Mock(first=Mock(wait_for=AsyncMock()))
    next_page = Mock(count=AsyncMock(return_value=1), click=AsyncMock())

    @asynccontextmanager
    async def navigation(**_args):
        yield

    def locator(query):
        if query.startswith("form"):
            return form
        assert query == "td.erq_searchv4_result_row"
        return result_cell

    page = Mock(
        goto=AsyncMock(),
        locator=Mock(side_effect=locator),
        get_by_role=Mock(return_value=next_page),
        expect_navigation=navigation,
        content=AsyncMock(side_effect=[first, second, repeated]),
    )
    monkeypatch.setattr(corehr, "with_browser", lambda search: asyncio.run(search(page)))
    save = Mock(return_value=1)
    status = Mock()
    monkeypatch.setattr(corehr, "save_jobs_batch", save)
    monkeypatch.setattr(corehr, "update_source_status", status)

    result = corehr.sync_corehr(
        "Synthetic University",
        "https://careers.example.invalid/pls/example/erq_search_package.search_form",
        "Dublin",
    )

    assert next_page.click.await_count == 2
    assert (result.result.found, result.result.persisted) == (2, 1)
    first_job, second_job = save.call_args.args[0]
    assert save.call_args.kwargs == {"enrich": True}
    assert [job["title"] for job in (first_job, second_job)] == [
        "Synthetic Lab Engineer",
        "Synthetic Clinical Engineer",
    ]
    assert [job["employment_type"] for job in (first_job, second_job)] == ["Fixed Term", "Permanent"]
    assert [parse_qs(urlsplit(job["url"]).query)["p_recruitment_id"] for job in (first_job, second_job)] == [
        ["501"],
        ["502"],
    ]
    assert "Department: Example Labs" in first_job["description"]
    assert "Department: Example Research" in second_job["description"]
    assert status.call_args.kwargs["opportunities_found"] == 2

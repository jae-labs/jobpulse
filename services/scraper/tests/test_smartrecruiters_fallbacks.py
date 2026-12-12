"""Offline behavior contracts for SmartRecruiters listing and detail fallbacks."""

import json
from io import BytesIO
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request

import pytest

from jobpulse_scraper.extractors import smartrecruiters as detail
from jobpulse_scraper.scrapers.parsers.smartrecruiters import parse_smartrecruiters_payload
from jobpulse_scraper.scrapers.providers.smartrecruiters import extract_smartrecruiters_opportunities

EMPLOYER = "Example Archive"
BOARD = "https://careers.smartrecruiters.com/example-archive"
POSTING = "https://jobs.smartrecruiters.com/example-archive/100"


def listing(posting_id: str, title: str) -> dict[str, object]:
    return {"id": posting_id, "name": title, "location": {"city": "Galway", "country": "Ireland"}}


def test_listing_discovers_embedded_board_and_deduplicates_between_pages() -> None:
    seen_offsets: list[str] = []
    first = listing("100", "Archive Cataloguer")
    duplicate = listing("100", "Alternate listing title")
    second = listing("101", "Collections Assistant")
    responses = iter(([first], [duplicate, second]))

    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        url = urlsplit(request.full_url)
        assert url.path == "/v1/companies/example-archive/postings"
        query = parse_qs(url.query)
        assert query["country"] == ["ie"]
        seen_offsets.append(query["offset"][0])
        return BytesIO(json.dumps({"content": next(responses), "totalFound": 3}).encode())

    jobs = extract_smartrecruiters_opportunities(
        EMPLOYER, "https://example.invalid/careers", f'<a href="{BOARD}">Open roles</a>', request_opener=fetch
    )

    assert seen_offsets == ["0", "1"]
    assert [(job["url"].rsplit("/", 1)[-1], job["title"]) for job in jobs] == [
        ("100", "Archive Cataloguer"),
        ("101", "Collections Assistant"),
    ]


def test_listing_with_no_board_reference_stays_offline() -> None:
    def unexpected_fetch(request: Request, **_kwargs: object) -> BytesIO:
        pytest.fail(f"unexpected request: {request.full_url}")

    assert (
        extract_smartrecruiters_opportunities(
            EMPLOYER, "https://example.invalid/careers", "<main>No board link</main>", request_opener=unexpected_fetch
        )
        == []
    )


def test_invalid_listing_is_not_indistinguishable_from_an_empty_board() -> None:
    assert parse_smartrecruiters_payload(EMPLOYER, "example-archive", {"content": []}) == []
    with pytest.raises(ValueError, match="Invalid smartrecruiters listing"):
        parse_smartrecruiters_payload(EMPLOYER, "example-archive", {"content": "temporarily unavailable"})


def test_detail_accepts_employer_section_when_posting_sections_are_empty(monkeypatch: pytest.MonkeyPatch) -> None:
    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        assert request.full_url == "https://api.smartrecruiters.com/v1/companies/example-archive/postings/100"
        payload = {"jobAd": {"sections": {"companyDescription": {"text": "<p>Example Archive digitizes maps.</p>"}}}}
        return BytesIO(json.dumps(payload).encode())

    monkeypatch.setattr(detail, "urlopen", fetch)

    assert detail.extract_smartrecruiters_job_spec(POSTING) == {"description": "Example Archive digitizes maps."}


def test_detail_fails_soft_on_unavailable_json_but_never_fetches_an_unknown_board(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    requests: list[str] = []

    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        requests.append(request.full_url)
        return BytesIO(b"<html>Temporarily unavailable</html>")

    monkeypatch.setattr(detail, "urlopen", fetch)

    assert detail.extract_smartrecruiters_job_spec("https://example.invalid/100") == {}
    assert requests == []
    assert detail.extract_smartrecruiters_job_spec(POSTING) == {}
    assert requests == ["https://api.smartrecruiters.com/v1/companies/example-archive/postings/100"]


def test_listing_does_not_report_partial_results_when_page_limit_is_exceeded() -> None:
    seen_offsets: list[int] = []

    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        offset = int(parse_qs(urlsplit(request.full_url).query)["offset"][0])
        seen_offsets.append(offset)
        record = listing(str(offset), "Cataloguing Assistant")
        return BytesIO(json.dumps({"content": [record], "totalFound": 21}).encode())

    with pytest.raises(ValueError, match="SmartRecruiters listing exceeded the page limit"):
        extract_smartrecruiters_opportunities(EMPLOYER, BOARD, request_opener=fetch)
    assert seen_offsets == list(range(20))

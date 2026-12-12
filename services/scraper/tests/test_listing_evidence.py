"""Published vacancy metadata must carry its own identity and location evidence."""

import json
from datetime import UTC, datetime

import pytest

from jobpulse_scraper.contracts import FetchResponse
from jobpulse_scraper.scrapers.parsers.availability import Probe, parse_availability
from jobpulse_scraper.scrapers.parsers.rezoomo import parse_rezoomo_payload
from jobpulse_scraper.scrapers.parsers.workday import (
    ireland_workday_facets,
    parse_workday_payload,
    workday_board_parts,
)

JOB_URL = "https://careers.example.invalid/jobs/12345"
JOB_TITLE = "Example Records Engineer"
WORKDAY_BOARD = "https://synthetic.wd5.myworkdayjobs.com/en-IE/Careers"
NOW = datetime(2026, 10, 9, tzinfo=UTC)


def test_nested_posting_identity_and_expiry_control_availability() -> None:
    document = {
        "@graph": [
            {"@type": "Organization", "name": "Example Studio"},
            {
                "@type": ["Thing", "JobPosting"],
                "title": JOB_TITLE,
                "url": JOB_URL,
                "validThrough": "2026-10-08T23:59:59Z",
            },
        ]
    }
    body = f'<script type="application/ld+json">{json.dumps(document)}</script>'.encode()
    result = parse_availability(
        Probe(id=1, title=JOB_TITLE, url=JOB_URL), FetchResponse(JOB_URL, 200, body, "text/html"), NOW
    )

    assert (result.state, result.evidence) == ("closed", "published_expiry")


def test_non_html_response_is_not_posting_evidence() -> None:
    result = parse_availability(
        Probe(id=1, title=JOB_TITLE, url=JOB_URL),
        FetchResponse(JOB_URL, 200, b'{"active": false}', "application/json"),
        NOW,
    )

    assert (result.state, result.evidence) == ("unverified", "no_posting_evidence")


@pytest.mark.parametrize(
    ("job_url", "evidence_data"),
    [
        ("https://careers.example.invalid/", {}),
        (JOB_URL, {"url": JOB_URL, "validThrough": 12345}),
    ],
)
def test_incomplete_identity_or_malformed_expiry_is_not_closure(
    job_url: str, evidence_data: dict[str, str | int]
) -> None:
    document = {"@type": "JobPosting", "title": JOB_TITLE, **evidence_data}
    body = f'<script type="application/ld+json">{json.dumps(document)}</script>'.encode()
    result = parse_availability(
        Probe(id=1, title=JOB_TITLE, url=job_url), FetchResponse(job_url, 200, body, "text/html"), NOW
    )

    assert (result.state, result.evidence) == ("unverified", "identity_unconfirmed")


@pytest.mark.parametrize(
    ("details", "state", "evidence"),
    [
        ("This job is no longer available.", "closed", "explicit_closure"),
        (
            "Responsibilities include documenting catalogue data, validating incoming records, and supporting "
            "weekly accessibility reviews. Requirements include experience with data entry and careful review of records.",
            "active",
            "published_detail",
        ),
        ("See the job board for information.", "unverified", "no_posting_evidence"),
    ],
)
def test_dedicated_description_is_evidence_only_when_it_has_posting_details(
    details: str, state: str, evidence: str
) -> None:
    body = f'<main><div class="job-description"><h1>{JOB_TITLE}</h1><p>{details}</p></div></main>'.encode()
    result = parse_availability(
        Probe(id=1, title=JOB_TITLE, url=JOB_URL), FetchResponse(JOB_URL, 200, body, "text/html"), NOW
    )

    assert (result.state, result.evidence) == (state, evidence)


def test_rezoomo_uses_only_published_rows_and_keeps_stated_terms() -> None:
    jobs = [
        {"id": 100, "name": "Unpublished Role", "location": "Dublin, Ireland", "isPublished": False},
        {
            "id": 101,
            "name": JOB_TITLE,
            "location": "Dublin, Ireland",
            "type": "Part Time",
            "salaryFrom": 40000,
            "description": "<p>Maintain the records index.</p>",
        },
        {"id": 101, "name": "Duplicate Role", "location": "Cork, Ireland"},
    ]
    rows = parse_rezoomo_payload("Example Studio", "synthetic", {"data": {"companyJobs": jobs}})

    assert [
        (r["external_id"], r["title"], r["employment_type"], r["salary_text"], r["description"], r["location"])
        for r in rows
    ] == [("101", JOB_TITLE, "Part Time", "€40000", "Maintain the records index.", "Dublin, Ireland")]


@pytest.mark.parametrize("data", [{}, {"data": {"companyJobs": None}}])
def test_rezoomo_does_not_confuse_bad_feed_with_an_empty_board(data: dict[str, object]) -> None:
    with pytest.raises(ValueError, match="Invalid Rezoomo listing"):
        parse_rezoomo_payload("Example Studio", "synthetic", data)


def test_workday_location_only_facet_can_supply_irish_evidence() -> None:
    payload = {
        "facets": [
            None,
            {
                "facetParameter": "nested",
                "values": [
                    {"facetParameter": "locations", "values": [{"id": "public-ireland", "descriptor": "Ireland"}]}
                ],
            },
        ],
        "total": 3,
        "jobPostings": [
            {"title": JOB_TITLE, "externalPath": "/job/12345", "locationsText": "Remote"},
            {"title": "Incomplete Irish Role", "locationsText": "Dublin, Ireland"},
            {"title": "Foreign Role", "externalPath": "/job/54321", "locationsText": "Paris, France"},
        ],
    }

    assert ireland_workday_facets(payload) == {"locations": ["public-ireland"]}
    rows = parse_workday_payload("Example Studio", WORKDAY_BOARD, payload)
    assert [(r["external_id"], r["location"], r["location_evidence"]) for r in rows] == [
        ("/job/12345", "Ireland", "workday_irish_facet")
    ]


@pytest.mark.parametrize(
    ("url", "message"),
    [
        ("https://careers.example.invalid/Careers", "Invalid Workday board"),
        ("https://synthetic.wd5.myworkdayjobs.com/en-IE", "Invalid Workday site"),
    ],
)
def test_workday_rejects_urls_without_a_provider_board_and_site(url: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        workday_board_parts(url)

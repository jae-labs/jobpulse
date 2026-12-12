"""Offline vacancy feeds preserve published identity, location, and compensation."""

import json

import pytest

from jobpulse_scraper.scrapers.parsers.ashby import parse_ashby_payload
from jobpulse_scraper.scrapers.parsers.dayforce import parse_dayforce_payload
from jobpulse_scraper.scrapers.parsers.jsonld import extract_jsonld_opportunities


def test_ashby_uses_irish_secondary_evidence_only_when_needed() -> None:
    base = "https://careers.example.invalid"
    jobs = [
        {
            "id": 0,
            "title": " Archive Curator ",
            "location": "Cork, Ireland",
            "secondaryLocations": [{"location": "Dublin, Ireland"}],
            "applyUrl": f"{base}/curator",
        },
        {
            "id": 7,
            "title": "Collections Planner",
            "location": "Paris, France",
            "secondaryLocations": ["Galway", {"location": "Galway, Ireland"}],
            "jobUrl": f"{base}/planner",
            "employmentType": "Part Time",
        },
        {
            "title": "Foreign Role",
            "location": "Paris, France",
            "secondaryLocations": [{"location": "Dublin, Ohio", "address": {"addressCountry": "US"}}],
            "jobUrl": f"{base}/foreign",
        },
        {"title": "Duplicate Role", "location": "Cork, Ireland", "jobUrl": f"{base}/curator"},
    ]

    rows = parse_ashby_payload("Example Archive", "example-archive", {"jobs": jobs})

    assert [(r["external_id"], r["title"], r["location"], r["url"], r["employment_type"]) for r in rows] == [
        ("0", "Archive Curator", "Cork, Ireland", f"{base}/curator", "See job post"),
        ("7", "Collections Planner", "Galway, Ireland", f"{base}/planner", "Part Time"),
    ]


def test_ashby_does_not_confuse_invalid_payload_with_an_empty_board() -> None:
    with pytest.raises(ValueError, match="Invalid ashby listing"):
        parse_ashby_payload("Example Archive", "example-archive", {"jobs": None})
    assert parse_ashby_payload("Example Archive", "example-archive", {"jobs": []}) == []


def test_dayforce_keeps_unique_published_addresses_and_first_posting_identity() -> None:
    galway = {"cityName": "Galway", "isoCountryCode": "IE"}
    location_rows = ["not a structured address", {}, galway, galway, {"cityName": "Cork", "isoCountryCode": "IE"}]
    postings = [
        "not a posting",
        {"jobTitle": "Missing Identity", "postingLocations": [galway]},
        {"jobPostingId": 15, "postingLocations": [galway]},
        {
            "jobPostingId": 0,
            "jobTitle": " Archive Coordinator ",
            "postingLocations": location_rows,
            "jobDescription": "&lt;p&gt;Maintain the catalogue.&lt;/p&gt;",
        },
        {"jobPostingId": 0, "jobTitle": "Duplicate Posting", "postingLocations": [galway]},
    ]

    (row,) = parse_dayforce_payload("Example Archive", "example-archive", "careers", "en-US", {"jobPostings": postings})

    assert row["title"] == "Archive Coordinator"
    assert row["location"] == "Galway, IE; Cork, IE"
    assert row["description"] == "Maintain the catalogue."
    assert row["url"] == "https://jobs.dayforcehcm.com/en-US/example-archive/careers/jobs/0"


def test_dayforce_does_not_confuse_invalid_payload_with_an_empty_board() -> None:
    with pytest.raises(ValueError, match="Invalid Dayforce listing"):
        parse_dayforce_payload("Example Archive", "example-archive", "careers", "en-US", {"jobPostings": None})
    assert parse_dayforce_payload("Example Archive", "example-archive", "careers", "en-US", {"jobPostings": []}) == []


@pytest.mark.parametrize(
    "leading_script",
    ['{"@graph":', "null", "false", "7", '"not available"', '{"@graph":null}', '{"@graph":7}'],
)
def test_jsonld_recovers_published_job_from_independent_graph_after_invalid_script(leading_script: str) -> None:
    listing = "https://careers.example.invalid/jobs"
    seen_urls = {f"{listing}/published"}
    graph = {
        "@graph": [
            {"@type": "Organization", "name": "Example Archive"},
            {"@type": "JobPosting", "url": "/jobs/untitled"},
            {"@type": "JobPosting", "title": "Existing Posting", "url": "/jobs/published"},
            {
                "@type": "JobPosting",
                "title": " Archive Technician ",
                "url": "/jobs/technician",
                "jobLocation": {
                    "address": {"addressLocality": "Cork", "addressRegion": "UNAVAILABLE", "addressCountry": "IE"}
                },
                "baseSalary": {"minValue": 42000, "maxValue": 48000},
            },
        ]
    }
    document = (
        f'<script type="application/ld+json">{leading_script}</script>'
        f'<script type="application/ld+json">{json.dumps(graph)}</script>'
    )

    (row,) = extract_jsonld_opportunities("Example Archive", listing, document, seen_urls)

    assert row["title"] == "Archive Technician"
    assert row["location"] == "Cork, IE"
    assert row["salary_text"] == "€42000 – €48000"
    assert row["url"] == f"{listing}/technician"
    assert seen_urls == {f"{listing}/published", f"{listing}/technician"}


@pytest.mark.parametrize("shape", ["document", "array", "graph-object", "graph-array"])
def test_jsonld_accepts_a_jobposting_in_each_supported_document_shape(shape: str) -> None:
    listing = "https://careers.example.invalid/jobs"
    posting = {
        "@type": "JobPosting",
        "title": "Archive Technician",
        "url": "/jobs/technician",
        "jobLocation": {"address": {"addressLocality": "Cork", "addressCountry": "IE"}},
    }
    documents = {
        "document": posting,
        "array": [posting],
        "graph-object": {"@graph": posting},
        "graph-array": {"@graph": [posting]},
    }
    page = f'<script type="application/ld+json">{json.dumps(documents[shape])}</script>'
    seen_urls: set[str] = set()

    (row,) = extract_jsonld_opportunities("Example Archive", listing, page, seen_urls)

    assert row["title"] == "Archive Technician"
    assert row["location"] == "Cork, IE"
    assert row["url"] == f"{listing}/technician"
    assert seen_urls == {f"{listing}/technician"}
    assert extract_jsonld_opportunities("Example Archive", listing, page, seen_urls) == []

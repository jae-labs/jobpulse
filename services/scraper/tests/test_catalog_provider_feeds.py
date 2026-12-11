"""Public vacancy adapters process synthetic response bytes through their normal entry points."""

import io
import json
from email.message import Message
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import pytest

from jobpulse_scraper.scrapers.generic.listing import extract_jobs_from_listing
from jobpulse_scraper.scrapers.providers.amazon import extract_amazon_opportunities
from jobpulse_scraper.scrapers.providers.oracle import extract_oracle_opportunities
from jobpulse_scraper.scrapers.providers.personio import extract_personio_opportunities


def response(payload):
    return io.BytesIO(json.dumps(payload).encode())


def test_amazon_keeps_explicit_scope_and_qualification_details_without_duplicate_jobs():
    payload = {
        "jobs": [
            {
                "title": "Synthetic Infrastructure Engineer",
                "city": "Dublin",
                "job_path": "/en/jobs/101/synthetic-infrastructure-engineer",
                "job_schedule_type": "Full-time",
                "description": "<p>Operate synthetic systems.</p>",
                "basic_qualifications": "<p>Experience with monitoring.</p>",
                "preferred_qualifications": "<p>Experience with restoration drills.</p>",
            },
            {"title": "Duplicate", "job_path": "/en/jobs/101/synthetic-infrastructure-engineer"},
            {"title": "Missing reference"},
        ],
    }
    requests = []

    def opener(request, **_kwargs):
        requests.append(urlsplit(request.full_url))
        return response(payload)

    jobs = extract_amazon_opportunities(
        "Synthetic Employer",
        "https://www.amazon.jobs/en/search.json?country=IRL&business_category[]=amazon-web-services",
        request_opener=opener,
    )

    (query,) = requests
    assert (query.netloc, query.path) == ("www.amazon.jobs", "/en/search.json")
    assert parse_qs(query.query) == {
        "country": ["IRL"],
        "business_category[]": ["amazon-web-services"],
        "result_limit": ["100"],
    }
    (job,) = jobs
    assert (job["title"], job["location"], job["employment_type"]) == (
        "Synthetic Infrastructure Engineer",
        "Dublin",
        "Full-time",
    )
    assert job["url"] == "https://www.amazon.jobs/en/jobs/101/synthetic-infrastructure-engineer"
    assert [line.strip() for line in job["description"].splitlines() if line.strip()] == [
        "Operate synthetic systems.",
        "Experience with monitoring.",
        "Experience with restoration drills.",
    ]


def test_oracle_uses_the_career_site_identity_and_only_returns_matching_locations():
    vacancy = {
        "Id": 201,
        "Title": "Synthetic Field Engineer",
        "PrimaryLocation": "Cork, Ireland",
        "ShortDescriptionStr": "Inspect fictional equipment.",
    }
    payload = {
        "items": [
            {
                "requisitionList": [
                    vacancy,
                    {**vacancy, "Title": "Duplicate"},
                    {**vacancy, "Id": 202, "Title": "Outside the region", "PrimaryLocation": "Paris, France"},
                ]
            }
        ]
    }
    requests = []

    def opener(request, **_kwargs):
        requests.append(urlsplit(request.full_url))
        return response(payload)

    jobs = extract_oracle_opportunities(
        "Synthetic Employer",
        "https://careers.example.invalid/hcmUI/CandidateExperience/en/sites/EXAMPLE",
        request_opener=opener,
    )

    (query,) = requests
    assert query.path.endswith("/recruitingCEJobRequisitions")
    assert parse_qs(query.query)["finder"] == ["findReqs;siteNumber=EXAMPLE,keyword=Ireland"]
    (job,) = jobs
    assert (job["title"], job["location"]) == ("Synthetic Field Engineer", "Cork, Ireland")
    assert job["url"] == (
        "https://careers.example.invalid/hcmUI/CandidateExperience/en/sites/EXAMPLE/requisitions/preview/201"
    )
    assert "Inspect fictional equipment." in job["description"]


@pytest.mark.parametrize(
    ("extract", "listing"),
    [
        (extract_amazon_opportunities, "https://www.amazon.jobs/en/search"),
        (extract_oracle_opportunities, "https://careers.example.invalid/hcmUI/CandidateExperience/en/sites/EXAMPLE"),
    ],
)
def test_malformed_provider_data_cannot_be_mistaken_for_a_verified_empty_feed(extract, listing):
    with pytest.raises(ValueError, match="Invalid .* listing"):
        extract("Synthetic Employer", listing, request_opener=lambda *args, **kwargs: response({"error": "failed"}))


def test_personio_404_falls_back_to_the_alternate_feed_and_preserves_its_link():
    requests = []
    feed = b"""
        <work-positions>
          <position>
            <id>303</id>
            <title>Synthetic Project Engineer</title>
            <work-locations><work-location country="IE" city="Galway"/></work-locations>
          </position>
        </work-positions>
    """

    def opener(request, **_kwargs):
        url = request.full_url
        requests.append(url)
        if url == "https://example.jobs.personio.de/xml?language=en":
            raise HTTPError(url, 404, "Synthetic feed missing", Message(), None)
        assert url == "https://example.jobs.personio.com/xml?language=en"
        return io.BytesIO(feed)

    (job,) = extract_personio_opportunities(
        "Synthetic Employer", "https://example.jobs.personio.de", request_opener=opener
    )

    assert requests == [
        "https://example.jobs.personio.de/xml?language=en",
        "https://example.jobs.personio.com/xml?language=en",
    ]
    assert (job["title"], job["location"], job["url"]) == (
        "Synthetic Project Engineer",
        "Galway",
        "https://example.jobs.personio.com/job/303",
    )


def test_confirmed_empty_provider_does_not_promote_a_stale_html_posting():
    requests = []

    def opener(request, **_kwargs):
        requests.append(request.full_url)
        return response({"jobs": []})

    html = '<a href="/job/404">Synthetic Stale Engineer</a>'
    jobs = extract_jobs_from_listing(
        "Synthetic Employer", "https://job-boards.greenhouse.io/example", html, "greenhouse", request_opener=opener
    )

    assert jobs == []
    assert requests == ["https://boards-api.greenhouse.io/v1/boards/example/jobs?content=true"]

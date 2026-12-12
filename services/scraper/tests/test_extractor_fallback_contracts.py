"""Preserve published role evidence when specialist detail extraction is incomplete."""

import json
from io import BytesIO
from urllib.request import Request

import pytest

from jobpulse_scraper.extractors import api_details, universal, workday_cxs

BODY = (
    "Maintain the reference catalogue and document weekly changes for the operations team. "
    "Review records against source documents and report discrepancies before publishing."
)
HTML_FALLBACK = {"description": BODY, "location": "Galway"}
WORKDAY_URL = "https://example.wd5.myworkdayjobs.com/en-IE/Careers/job/Galway/Archivist_12"
WORKDAY_API = "https://example.wd5.myworkdayjobs.com/wday/cxs/example/Careers/job/Galway/Archivist_12"


def test_workday_detail_preserves_location_and_part_time_contract(monkeypatch: pytest.MonkeyPatch) -> None:
    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        assert request.full_url == WORKDAY_API
        return BytesIO(
            json.dumps(
                {
                    "jobPostingInfo": {
                        "jobDescription": f"<p>{BODY}</p>",
                        "location": "Galway",
                        "timeType": "Part time",
                    }
                }
            ).encode()
        )

    monkeypatch.setattr(workday_cxs, "urlopen", fetch)

    assert workday_cxs.extract_workday_cxs_job_spec(WORKDAY_URL, "Archivist") == {
        "description": BODY,
        "location": "Galway",
        "employment_type": "Part time",
        "salary_text": None,
    }


@pytest.mark.parametrize("data", [b'{"jobPostingInfo":{"jobDescription":"Apply here"}}', b"not-json"])
def test_workday_incomplete_detail_falls_back_to_html(data: bytes, monkeypatch: pytest.MonkeyPatch) -> None:
    def fetch(request: Request, **_kwargs: object) -> BytesIO:
        assert request.full_url == WORKDAY_API
        return BytesIO(data)

    def html(url: str, company: str, title: str) -> dict[str, str]:
        assert (url, company, title) == (WORKDAY_URL, "Example Archive", "Archivist")
        return HTML_FALLBACK

    monkeypatch.setattr(workday_cxs, "urlopen", fetch)
    monkeypatch.setattr(universal, "extract_general_job_detail", html)

    assert universal.extract_universal_job_spec(WORKDAY_URL, "Example Archive", "Archivist") == HTML_FALLBACK


@pytest.mark.parametrize("item_count", [0, 2])
def test_oracle_requires_one_unambiguous_description(item_count: int, monkeypatch: pytest.MonkeyPatch) -> None:
    def fetch(_: str) -> dict[str, list[dict[str, str]]]:
        return {"items": [{"ExternalDescriptionStr": BODY}] * item_count}

    monkeypatch.setattr(api_details, "_get_json", fetch)

    assert (
        api_details.extract_api_job_spec(
            "https://example.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/123", "Example Archive"
        )
        == {}
    )


@pytest.mark.parametrize("description", [BODY, "See the index for the booklet."])
def test_pdf_booklet_wins_only_with_a_published_body(description: str, monkeypatch: pytest.MonkeyPatch) -> None:
    url = "https://careers.example.invalid/booklet.pdf"
    pdf = {"description": description, "location": "Cork"}

    def fetch_pdf(posting_url: str, title: str) -> dict[str, str]:
        assert (posting_url, title) == (url, "Archivist")
        return pdf

    monkeypatch.setattr(universal, "extract_pdf_job_spec", fetch_pdf)
    monkeypatch.setattr(universal, "extract_general_job_detail", lambda *_args: HTML_FALLBACK)

    expected = pdf if description == BODY else HTML_FALLBACK
    assert universal.extract_universal_job_spec(url, "Example Archive", "Archivist") == expected

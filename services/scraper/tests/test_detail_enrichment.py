import pytest

from jobpulse_scraper.extractors import universal
from jobpulse_scraper.pipeline.detail_enrichment import enrich_job


@pytest.mark.parametrize(
    ("listing_fields", "expected"),
    [
        ({}, ("Cork", "Permanent", "€55,000")),
        (
            {"location": None, "employment_type": None, "salary_text": None},
            ("Cork", "Permanent", "€55,000"),
        ),
        (
            {"location": "Ireland", "employment_type": "See job post", "salary_text": ""},
            ("Cork", "Permanent", "€55,000"),
        ),
        (
            {"location": "Galway", "employment_type": "Fixed-term", "salary_text": "€60,000"},
            ("Galway", "Fixed-term", "€60,000"),
        ),
    ],
    ids=("omitted", "null", "placeholder", "known"),
)
def test_verified_detail_fills_unknown_metadata_without_replacing_listing_facts(
    monkeypatch: pytest.MonkeyPatch,
    listing_fields: dict[str, str | None],
    expected: tuple[str, str, str],
) -> None:
    body = (
        "Our engineering team is hiring a developer to maintain internal planning software. "
        "You will review requirements, build accessible interfaces, and collaborate with designers and analysts. "
        "The role includes writing automated tests, documenting changes, and providing clear feedback during reviews."
    )
    job = {
        "title": "Software Developer",
        "company": "Synthetic employer",
        "url": "https://example.invalid/jobs/123",
        "description": "Open the notice for details.",
        "description_is_snippet": True,
        **listing_fields,
    }
    original = dict(job)

    def fake_extract(url: str, company: str, title: str) -> dict[str, str]:
        assert (url, company, title) == (job["url"], job["company"], job["title"])
        return {
            "description": body,
            "location": "Cork",
            "employment_type": "Permanent",
            "salary_text": "€55,000",
        }

    monkeypatch.setattr(universal, "extract_universal_job_spec", fake_extract)
    enriched = enrich_job(job)

    assert enriched["description"] == body
    assert "description_is_snippet" not in enriched
    assert tuple(enriched.get(key) for key in ("location", "employment_type", "salary_text")) == expected
    assert job == original

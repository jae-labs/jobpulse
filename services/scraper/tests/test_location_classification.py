"""Offline behavior of location labels shared by vacancy parsers."""

import pytest

from jobpulse_scraper.engine.location import is_explicit_ireland_location, is_ireland_location
from jobpulse_scraper.scrapers.parsers.greenhouse import parse_greenhouse_payload


@pytest.mark.parametrize(
    "location",
    [
        "Dublin, GA",
        "Dublin, CA",
        "Bellingham, WA)",
        "Boston, MA / Hybrid",
        "Seattle, Washington",
        "Cardiff, Wales",
        "Paris, France",
    ],
)
def test_foreign_locations_still_reject_state_codes_and_country_names(location: str) -> None:
    assert not is_ireland_location(location)
    assert not is_explicit_ireland_location(location)


def test_locality_and_country_preserve_irish_listing_without_keeping_foreign_dublin() -> None:
    payload = {
        "jobs": [
            {
                "id": job_id,
                "title": "Synthetic Data Steward",
                "location": {"name": location},
                "absolute_url": f"https://careers.example.invalid/jobs/{job_id}",
            }
            for job_id, location in [(10, "Galway, Ireland"), (20, "Dublin, GA")]
        ]
    }
    rows = parse_greenhouse_payload("Example Workshop", "synthetic", payload)

    assert [(row["external_id"], row["location"]) for row in rows] == [("10", "Galway, Ireland")]

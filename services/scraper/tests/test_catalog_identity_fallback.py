"""A missing posting URL uses vacancy identity fields rather than display noise."""

import pytest

from jobpulse_scraper.engine.normalization import normalized_key


def test_fallback_identity_matches_postgres_format_despite_title_and_company_variants():
    # md5('example systems::senior systems engineer::galway::fixed-term')
    expected = "39782777078b0d8a9629964d50f60f03"

    assert (
        normalized_key(
            "Example Systems Ireland Limited",
            "Sr. Systems Eng. [Req 092] (Fixed-Term) 2025 – Galway",
            location="Galway, Ireland",
            employment_type=" Fixed-term ",
        )
        == expected
    )
    assert (
        normalized_key(
            "Example Systems",
            "Senior Systems Engineer",
            location="Galway",
            employment_type="fixed-term",
        )
        == expected
    )


@pytest.mark.parametrize(
    ("company", "location", "contract"),
    [
        ("Alternate Systems", "Galway", "fixed-term"),
        ("Example Systems", "Cork", "fixed-term"),
        ("Example Systems", "Galway", "permanent"),
    ],
)
def test_fallback_does_not_group_distinct_employers_locations_or_contracts(company, location, contract):
    original = normalized_key(
        "Example Systems",
        "Senior Systems Engineer",
        location="Galway",
        employment_type="fixed-term",
    )

    assert normalized_key(company, "Senior Systems Engineer", location=location, employment_type=contract) != original

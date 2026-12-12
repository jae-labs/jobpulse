"""Salary extraction must preserve facts needed by database normalization."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from jobpulse_scraper.engine.salary import extract_salary_from_context


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Salary: €55.5–70k per annum", "€55.5–70k per annum"),
        ("Pay €45 - €55 per hour", "€45 - €55 per hour"),
        ("Salary: $9,000 monthly", "$9,000 monthly"),
        ("Compensation £55000/year", "£55000/year"),
        ("€60,000 - €75,000 annual", "€60,000 - €75,000 annual"),
        ("Pay €25/hr", "€25/hr"),
        ("Salary: €50 k per annum", "€50 k per annum"),
        ("Pay £25K–£30K per month", "£25K–£30K per month"),
        ("Salary: £50kpa", "£50kpa"),
        ("Compensation: £50kp.a.", "£50kp.a."),
        ("Pay: £50kto£70kpa", "£50kto£70kpa"),
        ("Salary negotiable", None),
    ],
)
def test_salary_extraction_preserves_advertised_units(text: str, expected: str | None) -> None:
    assert extract_salary_from_context(text) == expected


def test_salary_extraction_does_not_consume_k_from_following_word() -> None:
    assert extract_salary_from_context("Salary: €1000 knowledge of tooling") == "€1000"


@settings(derandomize=True, max_examples=120)
@given(
    label=st.sampled_from(("Salary", "Pay", "Compensation", "Remuneration")),
    currency=st.sampled_from(("€", "£", "$")),
    whole=st.integers(min_value=1000, max_value=200_000),
    cents=st.integers(min_value=0, max_value=99),
    grouped=st.booleans(),
    separator=st.one_of(st.none(), st.sampled_from((" - ", "–", " to "))),
    gap=st.sampled_from((" ", "  ", "\t", "\n")),
    trailing_prose=st.sampled_from(("knowledge of tooling", "Key requirements", "Kubernetes experience")),
)
def test_salary_extraction_ignores_scale_initial_in_following_prose(
    label: str,
    currency: str,
    whole: int,
    cents: int,
    grouped: bool,
    separator: str | None,
    gap: str,
    trailing_prose: str,
) -> None:
    amount = f"{whole:,}" if grouped else str(whole)
    if cents:
        amount += f".{cents:02d}"
    advertised = f"{currency}{amount}"
    if separator is not None:
        advertised = f"{currency}20{separator}{advertised}"

    assert extract_salary_from_context(f"{label}: {advertised}{gap}{trailing_prose}") == advertised

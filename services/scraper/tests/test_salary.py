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


@settings(derandomize=True, max_examples=120)
@given(
    label=st.sampled_from(("Salary", "Pay", "Compensation", "Remuneration")),
    currency=st.sampled_from(("€", "£", "$")),
    whole=st.integers(min_value=1000, max_value=200_000),
    cents=st.integers(min_value=0, max_value=99),
    grouped=st.booleans(),
    separator=st.one_of(st.none(), st.sampled_from((" - ", "–", " to "))),
    gap=st.sampled_from((" ", "  ", "\t", "\n")),
    period=st.sampled_from(("per annum", "per month", "annual")),
)
def test_salary_extraction_preserves_generated_amounts_and_periods(
    label: str,
    currency: str,
    whole: int,
    cents: int,
    grouped: bool,
    separator: str | None,
    gap: str,
    period: str,
) -> None:
    amount = f"{whole:,}" if grouped else str(whole)
    if cents:
        amount += f".{cents:02d}"
    advertised = f"{currency}{amount}"
    if separator is not None:
        advertised = f"{currency}20{separator}{advertised}"

    advertised += f" {period}"
    assert extract_salary_from_context(f"{label}:{gap}{advertised}") == advertised


@settings(derandomize=True, max_examples=60)
@given(
    currency=st.sampled_from(("€", "£", "$")),
    minimum=st.integers(min_value=20_000, max_value=150_000),
    spread=st.integers(min_value=1_000, max_value=35_000),
    separator=st.sampled_from(("-", "–", "to")),
    gap=st.sampled_from((" ", "  ", "\t", "\n")),
    repeat_currency=st.booleans(),
)
def test_detail_range_takes_precedence_over_a_single_title_amount(
    currency: str,
    minimum: int,
    spread: int,
    separator: str,
    gap: str,
    repeat_currency: bool,
) -> None:
    low = f"{currency}{minimum:,}"
    high = f"{currency if repeat_currency else ''}{minimum + spread:,}"
    title = f"Platform Engineer (Pay: {low} per year)"
    detail = f"Advertised band: {low}{gap}{separator}{gap}{high}{gap}per year."
    unrelated = f"Equipment budget: {currency}500."

    assert extract_salary_from_context(detail, title) == f"{low} {separator} {high} per year"
    assert extract_salary_from_context(unrelated, title) == f"{low} per year"
    assert extract_salary_from_context(unrelated, "Platform Engineer") is None

"""Offline contracts for the embedded Zoho careers listing."""

import html
import json

import pytest

from jobpulse_scraper.scrapers.parsers.zoho import parse_zoho_page

EMPLOYER = "Example Archive"
HOST = "careers.example.invalid"


def _listing(serialized: str) -> str:
    return f'<input id="jobs" value="{html.escape(serialized, quote=True)}">'


@pytest.mark.parametrize(
    ("page", "message"),
    [
        ('<input id="other" value="[]">', "Missing Zoho listing"),
        (_listing("{invalid"), "Invalid Zoho listing"),
        (_listing("{}"), "Invalid Zoho listing"),
    ],
)
def test_unreadable_listing_is_not_reported_as_empty(page: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        parse_zoho_page(EMPLOYER, HOST, page)


def test_published_empty_listing_returns_no_vacancies() -> None:
    assert parse_zoho_page(EMPLOYER, HOST, _listing("[]")) == []


def test_published_irish_openings_preserve_matching_detail_and_fallback() -> None:
    cork = {
        "id": " j-1 ",
        "Posting_Title": " Records & Data Analyst's Assistant ",
        "City": " Cork ",
        "Country": " Ireland ",
        "Publish": True,
    }
    galway = {**cork, "id": "j-2", "Posting_Title": "Archive Clerk", "City": "Galway"}
    openings = [
        {**cork, "id": "draft", "Publish": False},
        {**cork, "id": " "},
        {**cork, "id": "untitled", "Posting_Title": " "},
        {**cork, "id": "abroad", "City": "Paris", "Country": "France"},
        cork,
        galway,
    ]
    detail = "Maintain caretaker records. Salary: €55,000 - €65,000 per year."

    rows = parse_zoho_page(EMPLOYER, HOST, _listing(json.dumps(openings)), {"j-1": detail})
    assert [(row["title"], row["location"], row["url"], row["description"], row["salary_text"]) for row in rows] == [
        (
            "Records & Data Analyst's Assistant",
            "Cork, Ireland",
            "https://careers.example.invalid/jobs/Careers/j-1",
            detail,
            "€55,000 - €65,000 per year",
        ),
        (
            "Archive Clerk",
            "Galway, Ireland",
            "https://careers.example.invalid/jobs/Careers/j-2",
            "Example Archive position: Archive Clerk. Location: Galway, Ireland.",
            None,
        ),
    ]

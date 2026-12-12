"""Offline behavior checks for public careers-page adapters."""

import json
from collections.abc import Callable

import pytest

from jobpulse_scraper.scrapers.parsers.core_pages import parse_housing_agency_page, parse_kildare_page
from jobpulse_scraper.scrapers.parsers.ida import parse_ida_page
from jobpulse_scraper.scrapers.parsers.jobtrain import parse_jobtrain_html
from jobpulse_scraper.scrapers.parsers.musgrave import extract_musgrave_opportunities
from jobpulse_scraper.scrapers.parsers.recruitee import parse_recruitee_payload


def test_ida_uses_the_card_heading_and_coalesces_repeated_links() -> None:
    page = """
      <h1>Open roles</h1>
      <article><h3>Research &amp; Planning Analyst</h3>
        <div><a href="/vacancy/alpha">View Job</a></div>
        <div><a href="/vacancy/alpha">View Job</a></div>
      </article>
      <article><p><strong>Records Archivist</strong></p>
        <div><a href="/candidatemanager/beta">Details</a></div>
      </article>
      <footer><a href="/contact">Contact</a></footer>
    """
    rows = parse_ida_page(page, "https://careers.example.test/listings/")
    assert [(row["title"], row["url"]) for row in rows] == [
        ("Research & Planning Analyst", "https://careers.example.test/vacancy/alpha"),
        ("Records Archivist", "https://careers.example.test/candidatemanager/beta"),
    ]
    assert all(row["description_is_snippet"] is True and row["description"] == "" for row in rows)


@pytest.mark.parametrize(
    ("parse", "error"),
    [
        (parse_housing_agency_page, "Unrecognized Housing Agency listing"),
        (parse_kildare_page, "Unrecognized Kildare listing"),
        (lambda page: parse_ida_page(page, "https://careers.example.test"), "Unrecognized IDA careers page"),
    ],
)
def test_official_listing_distinguishes_explicit_empty_state_from_unexpected_page(
    parse: Callable[[str], list[dict[str, object]]], error: str
) -> None:
    assert parse("<h1>No vacancies</h1>") == []
    with pytest.raises(ValueError, match=error):
        parse("<h1>Calendar</h1><p>Events timetable</p>")


def test_housing_agency_excludes_navigation_and_marks_list_records_as_snippets() -> None:
    posting = """
      <a href="https://www.housingagency.ie/careers/example-research">
        <h3>Policy &amp; Research Analyst</h3>
      </a>
    """
    page = (
        '<a href="https://www.housingagency.ie/careers/"> <h3>Careers</h3> </a>'
        '<a href="https://www.housingagency.ie/careers/index">More</a>' + posting * 2
    )
    (row,) = parse_housing_agency_page(page)
    assert row["title"] == "Policy & Research Analyst"
    assert row["url"] == "https://www.housingagency.ie/careers/example-research"
    assert row["description_is_snippet"] is True
    assert row["employment_type"] == "See job post"


def test_kildare_decodes_booklet_filename_without_adding_unadvertised_metadata() -> None:
    booklet = '<a href="/example/Planning%20%26%20Data%20Analyst%20-%20Candidate%20Information%20Booklet.pdf">Read</a>'
    page = booklet * 2 + '<a href="/example/General%20application.pdf">Apply</a>'
    (row,) = parse_kildare_page(page)
    assert row["title"] == "Planning & Data Analyst"
    assert str(row["url"]).endswith(
        "/example/Planning%20%26%20Data%20Analyst%20-%20Candidate%20Information%20Booklet.pdf"
    )
    assert row["location"] == "County Kildare"
    assert row["employment_type"] == "See job post"
    assert row["description_is_snippet"] is True


def test_musgrave_embedded_data_deduplicates_and_preserves_closing_date_priority() -> None:
    url = "https://jobs.example.test/archivist"
    source = "jobs: " + json.dumps(
        [
            {
                "title": " Lab Archivist ",
                "permalink": url,
                "location": "Cork",
                "formatted_closing_date": "3 March",
                "closing_date": "2027-03-03",
            },
            {"title": "Repeated Archivist", "permalink": url},
            {"title": "Designer", "permalink": "https://jobs.example.test/designer", "closing_date": "2027-04-04"},
            {"title": "No link technician"},
            {"title": "", "permalink": "https://jobs.example.test/untitled"},
        ]
    )
    rows = extract_musgrave_opportunities("Example Workshop", source)
    assert [(row["title"], row["location"]) for row in rows] == [("Lab Archivist", "Cork"), ("Designer", "Ireland")]
    assert "Closing date: 3 March." in rows[0]["description"]
    assert "2027-03-03" not in rows[0]["description"]
    assert "Closing date: 2027-04-04." in rows[1]["description"]


@pytest.mark.parametrize("source", ["<div>Careers</div>", "jobs: [{invalid}]"])
def test_musgrave_does_not_invent_listings_in_absent_or_invalid_data(source: str) -> None:
    assert extract_musgrave_opportunities("Example Workshop", source) == []


def test_jobtrain_uses_job_card_titles_not_call_to_action_or_repeated_links() -> None:
    page = """
      <a href="/JobDetail?id=1">View</a>
      <a href="/JobDetail?id=1">Research &amp; Design Analyst</a>
      <a href="/JobDetail?id=1">Repeated Analyst</a>
      <a href="/JobDetail?id=2">Apply</a>
      <a href="/Contact">Contact desk</a>
    """
    (row,) = parse_jobtrain_html("Example Gallery", "https://jobs.example.test/", page)
    assert row["title"] == "Research & Design Analyst"
    assert row["url"] == "https://jobs.example.test/JobDetail?id=1"
    assert (
        row["description"]
        == "Example Gallery vacancy: Research & Design Analyst. Follow portal link for requirements and closing date."
    )


def test_recruitee_uses_explicit_offers_and_never_guesses_foreign_country() -> None:
    base = "https://jobs.example.test"
    payload = {
        "offers": [
            {"title": "Dataset Archivist", "careers_url": f"{base}/a", "country_code": "ie", "salary": {"min": 60000}},
            {"title": "Duplicate Archivist", "careers_url": f"{base}/a", "country_code": "IE"},
            {
                "title": "Research Director",
                "careers_apply_url": f"{base}/b",
                "location": "Cork",
                "salary": {"max": 80, "currency": "EUR", "period": "hourly"},
                "employment_type_code": "PART_TIME",
            },
            {
                "title": "Data Designer",
                "careers_url": f"{base}/c",
                "city": "Galway",
                "salary": {"min": 40000, "max": 50000},
            },
            {"title": "Foreign Analyst", "careers_url": f"{base}/d", "location": "Dublin", "country_code": "FR"},
            {"title": "Unlocated Analyst", "careers_url": f"{base}/e"},
            {"title": "Missing Link"},
        ]
    }
    rows = parse_recruitee_payload("Example Gallery", "example-gallery", payload)
    assert [
        (row["title"], row["url"], row["location"], row["salary_text"], row["employment_type"]) for row in rows
    ] == [
        ("Dataset Archivist", f"{base}/a", "Ireland", "From EUR 60000 annual", "Full-Time"),
        ("Research Director", f"{base}/b", "Cork, Ireland", "Up to EUR 80 hourly", "Part Time"),
        ("Data Designer", f"{base}/c", "Galway, Ireland", "EUR 40000 - 50000 annual", "Full-Time"),
    ]
    assert (
        rows[0]["description"]
        == "Example Gallery opportunity: Dataset Archivist. Consult official employer portal for full specifications."
    )


def test_recruitee_rejects_non_list_offers() -> None:
    with pytest.raises(ValueError, match="Invalid recruitee listing"):
        parse_recruitee_payload("Example Gallery", "example-gallery", {"offers": {}})


def test_ida_does_not_invent_title_for_unlabelled_job_link() -> None:
    page = '<p>Open roles</p><p><a href="/candidate/new">View Job</a></p>'
    assert parse_ida_page(page, "https://careers.example.test/") == []


def test_recruitee_derives_salary_from_description_when_offer_omits_salary_fields() -> None:
    payload = {
        "offers": [
            {
                "title": "Design Analyst",
                "careers_url": "https://jobs.example.test/design",
                "country_code": "IE",
                "city": "Limerick",
                "description": "<p>Prepare detailed engineering drawings for public projects. "
                "Salary: €60,000 - €75,000 annual.</p>",
                "requirements": "<p>Experience in collaborative design is required.</p>",
            }
        ]
    }
    (row,) = parse_recruitee_payload("Example Gallery", "example-gallery", payload)
    assert row["salary_text"] == "€60,000 - €75,000 annual"
    assert "Experience in collaborative design is required." in row["description"]

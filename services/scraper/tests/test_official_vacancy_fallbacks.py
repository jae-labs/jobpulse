"""Offline vacancy cards preserve identity when optional provider fields are incomplete."""

import pytest

from jobpulse_scraper.scrapers.parsers.google_core import _ds1_payload, extract_google_items
from jobpulse_scraper.scrapers.parsers.jobsireland_core import extract_jobsireland_cards


@pytest.mark.parametrize(
    "script",
    [
        "AF_initDataCallback({key: 'ds:1', sideChannel: {}})",
        "AF_initDataCallback({key: 'ds:1', data:[not_json], sideChannel: {}})",
    ],
)
def test_google_does_not_invent_payload_when_listing_script_is_incomplete(script: str) -> None:
    assert _ds1_payload(f"<script>{script}</script>") is None


def test_google_keeps_first_published_identity_and_skips_incomplete_records() -> None:
    listing = ["100", "Catalog Archivist", None, None, None, None, None, "", None, [["Cork, Ireland"]]]
    duplicate = ["100", "Different title", None, None, None, None, None, "", None, [["Galway, Ireland"]]]
    malformed = ["200", "Incomplete Location", None, None, None, None, None, "", None, "Cork, Ireland"]
    (result,) = extract_google_items([listing, duplicate, malformed, {"id": "500"}, ["300"], ["400", " "]])
    assert result == {
        "title": "Catalog Archivist",
        "company": "Google",
        "location": "Cork, Ireland",
        "employment_type": "See job post",
        "salary_text": None,
        "description": "Google position: Catalog Archivist. Location: Cork, Ireland.",
        "url": "https://www.google.com/about/careers/applications/jobs/results/100",
        "source": "Google",
    }


def test_jobsireland_recovers_heading_and_address_without_inventing_dates_or_coordinates() -> None:
    source = """
      <div class="job-heading" data-vacancyid="101"><h3>Archive &amp; Records Analyst</h3></div>
      <div class="job-heading" data-vacancyid="101"><h3>Repeated analysts</h3></div>
      <div class="job-heading" data-vacancyid="102"><h3>Apply</h3></div>
      <div class="job-heading" data-vacancyid="103"><h3>Exhibition Technician</h3></div>
      <ul class="drop" id="longlats">
        <li>53.00;;Example   Lane, Cork;Archive Records Analyst;101;#JOB-101</li>
        <li>incomplete entry</li>
      </ul>
    """
    recovered, unspecified = extract_jobsireland_cards(source)
    assert recovered["title"] == "Archive & Records Analyst"
    assert recovered["location"] == "Example Lane, Cork, Ireland"
    assert recovered["company"] == "JobsIreland Employer"
    assert recovered["url"] == "https://jobsireland.ie/en-US/job-Details?id=101"
    assert "Vacancy Reference: #JOB-101" in recovered["description"]
    assert "Coordinates:" not in recovered["description"]
    assert "Application Closing Date:" not in recovered["description"]
    assert unspecified["title"] == "Exhibition Technician"
    assert unspecified["location"] == "Ireland"


def test_jobsireland_accepts_published_cards_when_no_map_is_present() -> None:
    source = """
      <div class="job-heading" data-vacancyid="101">
        <input id="JobTitle" value="Archive Technician">
        <input id="Location" value="Galway, Ireland">
        <input id="EndDate" value="2027-01-17T00:00:00">
      </div>
    """
    (result,) = extract_jobsireland_cards(source)
    assert result["location"] == "Galway, Ireland"
    assert "Application Closing Date: 2027-01-17" in result["description"]
    assert "Coordinates:" not in result["description"]

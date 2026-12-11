"""Exercise listing translation with static HTML and feed payloads."""

import pytest

from jobpulse_scraper.scrapers.parsers.corehr_tables import (
    extract_corehr_table_opportunities,
    extract_thehirelab_opportunities,
)
from jobpulse_scraper.scrapers.parsers.teamtailor import parse_teamtailor_json, parse_teamtailor_rss


def test_corehr_builds_one_job_link_per_reference_and_preserves_contract() -> None:
    address = "https://portal.corehr.com/recruit/erq_search_v4"
    source = """
    <td class="erq_searchv4_result_row">
      <a class="erq_searchv4_big_anchor">Research &amp; Data Analyst (Fixed Term)</a>
      <a href="javascript:viewTheJobSpec('1234')">Details</a>
      <td>Department : </td><td class="erq_searchv4_heading5_text">Research &amp; Planning</td>
    <td class="erq_searchv4_result_row">
      <a class="erq_searchv4_big_anchor">Repeated Analyst</a>
      <a href="javascript:viewTheJobSpec('1234')">Details</a>
    <td class="erq_searchv4_result_row">
      <a class="erq_searchv4_big_anchor">Reference incomplete</a>
    """
    assert extract_corehr_table_opportunities("Example Institute", address, source) == [
        {
            "title": "Research & Data Analyst",
            "company": "Example Institute",
            "location": "Dublin, Ireland",
            "employment_type": "Fixed Term",
            "salary_text": None,
            "description": "Example Institute position: Research & Data Analyst. Department: Research & Planning. Reference: 1234.",
            "url": "https://portal.corehr.com/recruit/erq_jobspec_version_4.display_form?"
            "p_company=1&p_internal_external=E&p_display_in_irish=N&p_display_apply_ind=Y&p_recruitment_id=1234",
            "source": "Example Institute",
        }
    ]
    assert extract_corehr_table_opportunities("Example Institute", "https://jobs.example.test", source) == []


def test_thehirelab_resolves_queries_and_uses_heading_when_no_title_span() -> None:
    source = """
    <tr onclick="jobNavigation('/job/7?team=design&amp;lang=en')">
      <td><span id="jobTitleLink">Design &amp; Research Engineer</span></td>
    </tr>
    <tr onclick="jobNavigation('/job/7?team=design&amp;lang=en')">
      <td><strong>Repeated Engineer</strong></td>
    </tr>
    <tr onclick="jobNavigation('../job/9')">
      <td><h3>Data Platform Engineer</h3><span>€60,000 - €75,000 annual</span></td>
    </tr>
    <tr onclick="jobNavigation('/job/10')"><td>No title</td></tr>
    """
    result = extract_thehirelab_opportunities("Example Studio", "https://jobs.example.test/open/list", source)
    assert [(entry["title"], entry["url"]) for entry in result] == [
        ("Design & Research Engineer", "https://jobs.example.test/job/7?team=design&lang=en"),
        ("Data Platform Engineer", "https://jobs.example.test/job/9"),
    ]
    assert result[1]["description"] == "Example Studio vacancy: Data Platform Engineer. See portal for details."
    assert result[1]["salary_text"] == "€60,000 - €75,000 annual"
    assert extract_thehirelab_opportunities("Example Studio", "https://jobs.example.test/open/list", "<table/>") == []


def test_teamtailor_rss_filters_invalid_and_duplicate_entries_and_reads_locations() -> None:
    source = b"""
    <rss xmlns:tt="https://schema.example.test/">
      <channel>
        <item><link>https://jobs.example.test/missing-title</link></item>
        <item><title>Missing Link Analyst</title><link> </link></item>
        <item><title>Remote Analyst</title><link>https://jobs.example.test/foreign</link>
              <category>Paris, France</category></item>
        <item><title>Research &amp; Design Analyst</title>
              <link> https://jobs.example.test/galway </link>
              <tt:city> </tt:city><category>Galway, Ireland</category>
              <description><![CDATA[<p>Maintain a research catalogue.</p>]]></description></item>
        <item><title>Repeated Analyst</title><link>https://jobs.example.test/galway</link>
              <tt:location>Cork, Ireland</tt:location></item>
        <item><title>Dublin Records Archivist</title><link>https://jobs.example.test/dublin</link>
              <description><![CDATA[<p>Based in Dublin, Ireland, maintain historical records.</p>]]></description></item>
        <item><title>Lab Technician</title><link>https://jobs.example.test/cork</link>
              <tt:location>Cork, Ireland</tt:location></item>
      </channel>
    </rss>
    """
    result = parse_teamtailor_rss("Example Archive", source)
    assert [(job["title"], job["location"], job["url"], job["description"]) for job in result] == [
        (
            "Research & Design Analyst",
            "Galway, Ireland",
            "https://jobs.example.test/galway",
            "Maintain a research catalogue.",
        ),
        (
            "Dublin Records Archivist",
            "Dublin, Ireland",
            "https://jobs.example.test/dublin",
            "Based in Dublin, Ireland, maintain historical records.",
        ),
        ("Lab Technician", "Cork, Ireland", "https://jobs.example.test/cork", ""),
    ]
    assert all(job["company"] == "Example Archive" and job["source"] == "Example Archive" for job in result)


def test_teamtailor_rss_rejects_non_rss_document() -> None:
    with pytest.raises(ValueError, match="Invalid Teamtailor RSS"):
        parse_teamtailor_rss("Example Archive", b"<html/>")


def test_teamtailor_json_resolves_links_and_locations_across_feed_shapes() -> None:
    data = [
        {"id": "untitled"},
        {"title": "Missing Link Analyst", "locations": ["Cork"]},
        {"id": "foreign", "title": "Remote Analyst", "locations": ["Paris, France"]},
        {
            "id": "preferred",
            "links": {"careersite-job-url": "https://jobs.example.test/preferred"},
            "attributes": {
                "title": "Design &amp; Research Analyst",
                "url": "https://jobs.example.test/alternative",
                "locations": ["Galway", "Cork"],
                "body": "<p>Maintain the design catalogue.</p>",
            },
        },
        {"title": "Duplicate Analyst", "url": "https://jobs.example.test/preferred", "locations": ["Cork"]},
        {
            "id": "fallback",
            "attributes": {
                "title": "Records Archivist",
                "locations_names": "Dublin, Ireland",
                "pitch": "<p>Digitise records.</p>",
            },
        },
    ]
    expected = [
        (
            "Design & Research Analyst",
            "Galway, Cork",
            "https://jobs.example.test/preferred",
            "Maintain the design catalogue.",
        ),
        (
            "Records Archivist",
            "Dublin, Ireland",
            "https://example-fixture.teamtailor.com/jobs/fallback",
            "Digitise records.",
        ),
    ]
    for payload in (data, {"data": data}, {"jobs": data}):
        rows = parse_teamtailor_json("Example Archive", "example-fixture", payload)
        assert [(row["title"], row["location"], row["url"], row["description"]) for row in rows] == expected


@pytest.mark.parametrize("data", [None, {"data": "not a listing"}, {"listing": []}])
def test_teamtailor_json_rejects_invalid_feed_shapes(data: object) -> None:
    with pytest.raises(ValueError, match="Invalid Teamtailor JSON"):
        parse_teamtailor_json("Example Archive", "example-fixture", data)

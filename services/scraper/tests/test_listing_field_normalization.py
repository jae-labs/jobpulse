"""Static inputs exercise listing identity, location, and compensation normalization."""

import pytest

from jobpulse_scraper.scrapers.parsers.lidl import parse_lidl_payload
from jobpulse_scraper.scrapers.parsers.personio import parse_personio_xml
from jobpulse_scraper.scrapers.parsers.sitemap import _locs, _microdata_opportunity
from jobpulse_scraper.scrapers.parsers.workable import parse_workable_payload


def test_lidl_keeps_the_first_valid_url_and_reports_only_supplied_location_and_contract():
    base = "https://careers.example.invalid"
    jobs = [
        {
            "title": "  Stockroom Planner  ",
            "jobDetailUrl": f"{base}/a",
            "location": {"city": "Limerick", "name": "Region"},
            "contractType": "Part Time",
        },
        {"title": "Duplicate planner", "jobDetailUrl": f"{base}/a"},
        {"title": "Store Designer", "jobDetailUrl": f"{base}/b", "location": {"name": "County Cork"}},
        {"title": "Operations Analyst", "jobDetailUrl": f"{base}/c", "location": None},
        {"title": "", "jobDetailUrl": f"{base}/d"},
        {"title": "Missing URL"},
    ]
    rows = parse_lidl_payload("Example Workshop", "synthetic-tenant", {"jobs": jobs})
    assert [(r["title"], r["url"], r["location"], r["employment_type"], r["salary_text"]) for r in rows] == [
        ("Stockroom Planner", f"{base}/a", "Limerick", "Part Time", None),
        ("Store Designer", f"{base}/b", "County Cork", "See job post", None),
        ("Operations Analyst", f"{base}/c", "Ireland", "See job post", None),
    ]


@pytest.mark.parametrize("data", [[], {"jobs": None}])
def test_lidl_does_not_treat_an_invalid_response_as_an_empty_listing(data):
    with pytest.raises(ValueError, match="Invalid Lidl listing"):
        parse_lidl_payload("Example Workshop", "synthetic-tenant", data)


def test_personio_combines_published_description_sections_and_normalizes_irish_locations():
    feed = b"""
      <work-positions>
        <position><id>101</id><title>Records &amp; Data Analyst</title><office>Paris</office>
          <work-location country=" irl " city="Galway"/>
          <job-description><name>Duties</name><value><![CDATA[<p>Maintain a research catalogue.</p>]]></value></job-description>
          <job-description><value>Salary: &#8364;45,000 - &#8364;55,000 annual</value></job-description>
          <employmentType>part time</employmentType>
        </position>
        <position><id>101</id><title>Duplicate Analyst</title><office>Cork</office></position>
        <position><id>102</id><title>Design Engineer</title><work-location country="IE">Limerick</work-location></position>
        <position><id>103</id><title>Data Designer</title><office>Cork</office><work-location country="FR" city="Lyon"/></position>
        <position><id>104</id><title>Foreign Engineer</title><office>Paris</office></position>
        <position><id>105</id><office>Cork</office></position>
        <position><title>Missing ID</title><office>Cork</office></position>
      </work-positions>
    """
    prefix = "https://synthetic-workshop.jobs.personio.de/job/"
    rows = parse_personio_xml("Example Workshop", "synthetic-workshop", "de", feed)
    assert [(r["title"], r["url"], r["location"], r["employment_type"]) for r in rows] == [
        ("Records & Data Analyst", prefix + "101", "Galway", "Part Time"),
        ("Design Engineer", prefix + "102", "Limerick", "See job post"),
        ("Data Designer", prefix + "103", "Cork", "See job post"),
    ]
    assert rows[0]["description"] == "Duties: Maintain a research catalogue.\n\nSalary: €45,000 - €55,000 annual"
    assert rows[0]["salary_text"] == "€45,000 - €55,000 annual"
    assert rows[1]["description"] == ""
    assert rows[1]["salary_text"] is None


def test_personio_rejects_an_unrelated_xml_root():
    with pytest.raises(ValueError, match="Invalid Personio feed"):
        parse_personio_xml("Example Workshop", "synthetic-workshop", "de", b"<calendar/>")


def test_sitemap_preserves_order_trims_whitespace_and_rejects_malformed_xml():
    assert _locs(
        '<urlset xmlns="urn:synthetic-sitemap"><url><loc> https://careers.example.invalid/a </loc></url>'
        "<url><loc/></url><url><loc>https://careers.example.invalid/b</loc></url></urlset>"
    ) == ["https://careers.example.invalid/a", "https://careers.example.invalid/b"]
    with pytest.raises(ValueError, match="Invalid sitemap XML"):
        _locs("<urlset>")


@pytest.mark.parametrize("html", ["<section>Careers</section>", '<h1 itemprop="title"> </h1>'])
def test_sitemap_drops_microdata_without_a_published_title(html):
    assert _microdata_opportunity("Example Workshop", "https://careers.example.invalid/a", html) is None


def test_sitemap_reports_location_and_salary_from_published_microdata():
    url = "https://careers.example.invalid/a"
    row = _microdata_opportunity(
        "Example Workshop",
        url,
        '<h1 itemprop="title">Design &amp; Planning Analyst</h1>'
        '<section itemprop="description">Design fixtures. Salary: €60,000 - €75,000 annual.</section>'
        '<span itemprop="addressLocality">Galway</span><span itemprop="addressCountry">Ireland</span>',
    )
    assert row is not None
    assert row["title"] == "Design & Planning Analyst"
    assert row["location"] == "Galway, Ireland"
    assert row["url"] == url
    assert row["salary_text"] == "€60,000 - €75,000 annual"


def test_workable_skips_missing_posting_codes_without_losing_valid_jobs():
    jobs = [
        {"title": "Missing reference", "city": "Dublin"},
        {"title": "Research Coordinator", "city": "Galway", "shortcode": "  A123  "},
        {"title": "Blank reference", "city": "Cork", "shortcode": "  "},
        {"title": "Null reference", "city": "Waterford", "shortcode": None},
        {"title": "Data Steward", "city": "Maynooth", "shortcode": "B456"},
        {"title": "Repeated Research Coordinator", "city": "Galway", "shortcode": "A123"},
    ]
    rows = parse_workable_payload("Example Workshop", "synthetic-workshop", {"jobs": jobs})

    assert [(row["title"], row["external_id"], row["url"]) for row in rows] == [
        ("Research Coordinator", "A123", "https://apply.workable.com/synthetic-workshop/j/A123/"),
        ("Data Steward", "B456", "https://apply.workable.com/synthetic-workshop/j/B456/"),
    ]

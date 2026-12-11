"""PublicJobs competition imports stay testable with synthetic pages and no service calls."""

from unittest.mock import Mock

import pytest

from jobpulse_scraper.scrapers.core import publicjobs

LISTINGS = "https://public-jobs.example.invalid/careers"
DETAIL = "https://public-jobs.example.invalid/candidate/so/pm/sample"


def test_sync_enriches_one_listing_per_card_and_preserves_fallback_job(monkeypatch):
    detail_path = "/candidate/so/pm/sample"
    missing_path = "/candidate/so/pm/missing"
    card = f'<div data-title="  Roads &amp; Transport Officer "><a href="{detail_path}">Open</a></div>'
    listing = f'{card}{card}<div data-title="Archive Officer"><a href="{missing_path}">Open</a></div>'
    details = """
        <header><nav>Department/Authority Not the employer</nav></header>
        <script>Role summary: not a real responsibility</script>
        <main>
          <div>Department/Authority Example Works Authority</div>
          <div>Working pattern Standard</div>
          <div>County Location Cork</div>
          <div>Closing Date for Application 18 January</div>
          <div>Contract Fixed Term</div>
          <div>Type of role Technical</div>
          <section>Role summary: Maintain roads &amp; bridges &#8212; and plan repairs.</section>
          <section>How to Apply This is not a responsibility.</section>
          <a href="/booklets/sample.pdf">Candidate Information Booklet</a>
        </main>
        <footer>Job summary: unrelated footer</footer>
    """
    pages = {LISTINGS: listing, DETAIL: details, f"https://public-jobs.example.invalid{missing_path}": ""}
    fetch = Mock(side_effect=pages.__getitem__)
    save = Mock(return_value=1)
    report = Mock()
    monkeypatch.setattr(publicjobs, "PUBLICJOBS_URL", LISTINGS)
    monkeypatch.setattr(publicjobs, "fetch_page", fetch)
    monkeypatch.setattr(publicjobs, "save_jobs_batch", save)
    monkeypatch.setattr(publicjobs, "update_source_status", report)

    result = publicjobs.sync_publicjobs()

    assert [call.args[0] for call in fetch.call_args_list] == list(pages)
    save.assert_called_once()
    assert save.call_args.kwargs == {"enrich": True}
    assert save.call_args.args[0] == [
        {
            "title": "Roads & Transport Officer",
            "company": "Example Works Authority",
            "location": "Cork",
            "employment_type": "Fixed Term",
            "description": (
                "Department / Authority: Example Works Authority\n"
                "Contract: Fixed Term | Closing Date: 18 January\n"
                "Location: Cork\n\n"
                "Role Summary & Key Responsibilities:\nMaintain roads & bridges — and plan repairs.\n\n"
                "Official Candidate Information Booklet: https://public-jobs.example.invalid/booklets/sample.pdf"
            ),
            "url": DETAIL,
            "source": "PublicJobs.ie",
        },
        {
            "title": "Archive Officer",
            "company": "PublicJobs.ie",
            "location": "Ireland - see job post",
            "employment_type": "Permanent / Specified Purpose",
            "description": "PublicJobs competition: Archive Officer. See official competition booklet for details.",
            "url": f"https://public-jobs.example.invalid{missing_path}",
            "source": "PublicJobs.ie",
        },
    ]
    assert result.result.found == 1
    report.assert_called_once_with(
        "PublicJobs.ie",
        "Synced",
        "Read 2 opportunities; kept 1 opportunities with full specifications.",
        opportunities_found=1,
    )


@pytest.mark.parametrize(
    ("posted_contract", "expected"),
    [
        ("Permanent contract", "Permanent"),
        ("Specified purpose panel", "Specified Purpose"),
        ("Temporary placement", "Temporary"),
        ("Part-time role", "Part-Time"),
    ],
)
def test_detail_preserves_contract_category_without_inventing_department_or_location(
    monkeypatch, posted_contract, expected
):
    synthetic_page = (
        f"<p>Department/Authority Public Sector</p><p>Working pattern Standard</p>"
        f"<p>Contract {posted_contract}</p><p>Type of role Technical</p><p>Maintain a collection.</p>"
    )
    monkeypatch.setattr(publicjobs, "fetch_page", lambda _url: synthetic_page)

    detail = publicjobs.extract_publicjobs_detail(DETAIL, "Archive Officer")

    assert (detail["company"], detail["location"], detail["employment_type"]) == ("PublicJobs.ie", "Ireland", expected)
    assert "Maintain a collection." in detail["description"]


def test_unavailable_detail_returns_no_unsupported_claims(monkeypatch):
    monkeypatch.setattr(publicjobs, "fetch_page", Mock(side_effect=TimeoutError("Synthetic detail unavailable")))

    assert publicjobs.extract_publicjobs_detail(DETAIL, "Archive Officer") == {}

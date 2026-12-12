"""Contract tests for the text shown in collected vacancy records."""

import pytest

from jobpulse_scraper.engine.text_cleaner import (
    clean_description_text,
    clean_pdf_title,
    extract_surrounding_text,
    normalize_location,
)


@pytest.mark.parametrize(
    ("label", "href", "expected"),
    [
        (" Senior Archivist Candidate Information Booklet ", "/jobs/archive-2026.pdf", "Senior Archivist"),
        ("Download", "/jobs/Junior%20Archivist_Candidate_Information_Booklet_May_2026.PDF", "Junior Archivist"),
        ("", "/jobs/HR.pdf", "HR.pdf"),
        ("Download", "/jobs/Community_Archivist.PDF?download=1", "Community Archivist"),
        ("PDF", "/jobs/Records_Assistant.pdf#page=2", "Records Assistant"),
        ("View", "/jobs/Archive_Lead.pdf?label=/reports/weekly#page=1", "Archive Lead"),
        ("Download", "/jobs/C%23_Developer.pdf?download=1", "C# Developer"),
        ("View", "/jobs/Who%3F_Editor.pdf#page=1", "Who? Editor"),
        ("PDF", "https://example.invalid/j/Filing_Clerk.pdf?download=1#page=2", "Filing Clerk"),
        ("Senior Archivist", "/jobs/old_filename.pdf?download=1#page=2", "Senior Archivist"),
    ],
)
def test_pdf_title_prefers_role_label_and_uses_filename_for_generic_anchors(
    label: str, href: str, expected: str
) -> None:
    assert clean_pdf_title(label, href) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("  Cork\t– Hybrid  ", "Cork, Ireland (Hybrid)"),
        ("On-site Belfast", "Belfast, Northern Ireland (On-site)"),
        ("Remote", "Ireland (Remote)"),
        ("Various locations in Ireland", "Ireland"),
        ("West Harbour", "West Harbour"),
        ("Visit our portal for details about all employer office locations.", "Ireland"),
    ],
)
def test_location_display_preserves_work_mode_and_does_not_invent_a_city(raw: str, expected: str) -> None:
    assert normalize_location(raw) == expected


def test_pdf_context_retains_adjacent_salary_but_missing_link_has_no_context() -> None:
    document = (
        '<p>Salary: €28 per hour</p><a href="/jobs/archivist.pdf">Candidate booklet</a>'
        "<p>Applications are accepted by post.</p>"
    )
    assert extract_surrounding_text(document, "/jobs/archivist.pdf") == (
        "Salary: €28 per hour Candidate booklet Applications are accepted by post."
    )
    assert extract_surrounding_text(document, "/jobs/missing.pdf") == ""


def test_empty_description_after_cleaning_does_not_publish_boilerplate() -> None:
    markup = "<p>  </p><p>  </p><p>  </p><p>  </p><p>  </p><p>  </p>"
    assert clean_description_text(markup, "Example Archive", "Archivist") == (
        "Example Archive opportunity: Archivist. Consult official employer portal for full specifications."
    )

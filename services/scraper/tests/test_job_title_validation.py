"""Search controls and listing summaries are not individual vacancies."""

import pytest

from jobpulse_scraper.engine.validators import is_valid_job_title


@pytest.mark.parametrize(
    "title",
    [
        "Terms and conditions",
        "Jobs 44",
        "Executive jobs 690,514 open jobs",
        "View all customer support vacancies",
        "PAGE \t  2",
        "Customer Support — Join our team",
        "Departments",
        "Current vacancies",
        "  \t\n  ",
    ],
)
def test_listing_copy_does_not_pass_for_a_role(title: str) -> None:
    assert not is_valid_job_title(title)


@pytest.mark.parametrize(
    "title",
    [
        "  NURSE  ",
        "Senior\tSupport\nEngineer",
        "2026 Graduate Engineer",
        "Technical Writer — Accessibility",
    ],
)
def test_valid_job_titles_with_ordinary_listing_markup_are_not_discarded(title: str) -> None:
    assert is_valid_job_title(title)


@pytest.mark.parametrize(
    ("reference", "expected"),
    [
        ("/jobs/research-coordinator/", True),
        ("/jobs/research-coordinator/#duties", True),
        ("/jobs/#main-content", False),
        ("/jobs/#", False),
        ("/jobs/page/2", False),
    ],
)
def test_a_role_like_link_label_is_not_enough_when_the_link_is_only_navigation(reference: str, expected: bool) -> None:
    assert is_valid_job_title("Research Coordinator", reference) is expected

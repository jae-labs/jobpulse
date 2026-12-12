"""Offline website-seed import and diagnostics contracts."""

import json
from pathlib import Path

import pytest

from jobpulse_scraper.config.loader import get_employers_tuples, load_websites_config, validate_websites_config


@pytest.mark.parametrize(
    ("filename", "content"),
    [
        (
            "websites.yaml",
            """
websites:
  - name: "  Archive Workshop  "
    careers_url: " https://archive.example.invalid/careers "
  - name: Museum Studio
    sector: Culture
    priority: 12
    careers_url: https://museum.example.invalid/vacancies
    enabled: false
    notes: "  Paused for review  "
""",
        ),
        (
            "websites.json",
            json.dumps(
                [
                    {"name": "  Archive Workshop  ", "careers_url": " https://archive.example.invalid/careers "},
                    {
                        "name": "Museum Studio",
                        "sector": "Culture",
                        "priority": 12,
                        "careers_url": "https://museum.example.invalid/vacancies",
                        "enabled": False,
                        "notes": "  Paused for review  ",
                    },
                ]
            ),
        ),
    ],
)
def test_offline_seed_keeps_disabled_employers_for_review_but_not_for_enabled_selection(
    tmp_path: Path, filename: str, content: str
) -> None:
    path = tmp_path / filename
    path.write_text(content, encoding="utf-8")
    websites = load_websites_config(path)

    assert websites[0] == {
        "name": "Archive Workshop",
        "sector": "General",
        "priority": 50,
        "careers_url": "https://archive.example.invalid/careers",
        "enabled": True,
        "scraper": "generic_crawler",
        "scraper_type": "watchlist",
        "notes": "",
    }
    assert websites[1]["enabled"] is False
    assert websites[1]["notes"] == "Paused for review"
    enabled = ("Archive Workshop", "General", 50, "https://archive.example.invalid/careers")
    disabled = ("Museum Studio", "Culture", 12, "https://museum.example.invalid/vacancies")
    assert get_employers_tuples(websites) == [enabled, disabled]
    assert get_employers_tuples(websites, enabled_only=True) == [enabled]


@pytest.mark.parametrize("invalid_priority", [True, "12", 0, 101])
def test_seed_rejects_duplicate_name_and_bad_priority_in_one_report(
    tmp_path: Path, invalid_priority: bool | str | int
) -> None:
    path = tmp_path / "websites.json"
    seed = [
        {"name": "Archive Workshop", "careers_url": "https://archive.example.invalid/careers", "priority": 1},
        {
            "name": "archive workshop",
            "careers_url": "https://other.example.invalid/careers",
            "priority": invalid_priority,
        },
        {"name": "Museum Studio", "careers_url": "https://museum.example.invalid/careers", "priority": 100},
    ]
    path.write_text(json.dumps({"websites": seed}), encoding="utf-8")

    with pytest.raises(ValueError) as error:
        load_websites_config(path)

    message = str(error.value)
    assert str(path) in message
    assert message.count("Priority must be an integer between 1 and 100") == 1
    assert "Entry #2 ('archive workshop'): Duplicate employer name" in message
    assert (
        f"Entry #2 ('archive workshop'): Priority must be an integer between 1 and 100 (got {invalid_priority})"
        in message
    )


def test_preloaded_seed_validation_reports_empty_and_incomplete_rows() -> None:
    assert validate_websites_config([]) == ["No websites loaded. Check config/websites.yaml."]
    assert validate_websites_config(
        [
            {"careers_url": "https://archive.example.invalid/careers", "priority": 10},
            {"name": "Museum Studio", "priority": 50},
        ]
    ) == [
        "Entry #1: Missing required field 'name'",
        "Entry #2 ('Museum Studio'): Invalid careers_url 'None'",
    ]

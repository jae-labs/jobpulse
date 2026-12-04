"""Pure supplied-source parsing for google acquisition workflows."""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from typing import Any

from jobpulse_scraper.engine.location import is_explicit_ireland_location
from jobpulse_scraper.engine.salary import extract_salary_from_context
from jobpulse_scraper.engine.text_cleaner import clean_html_description

_JOB_URL = "https://www.google.com/about/careers/applications/jobs/results/{job_id}"

_DS1_DATA = re.compile(r"data:(\[.*?\]), sideChannel", re.S)


class _ScriptCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._in_script = False
        self._buf: list[str] = []
        self.scripts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            self._in_script = True
            self._buf = []

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._in_script:
            self.scripts.append("".join(self._buf))
            self._in_script = False
            self._buf = []

    def handle_data(self, data: str) -> None:
        if self._in_script:
            self._buf.append(data)


def _ds1_payload(html_text: str) -> list[Any] | None:
    """Return the decoded ``ds:1`` data array, or ``None`` when absent."""
    collector = _ScriptCollector()
    collector.feed(html_text)
    collector.close()
    for script in collector.scripts:
        if "key: 'ds:1'" not in script:
            continue
        data = _DS1_DATA.search(script)
        if not data:
            continue
        try:
            payload = json.loads(data.group(1))
        except ValueError:
            return None
        return payload if isinstance(payload, list) else None
    return None


def _string(record: list[Any], index: int) -> str:
    if index >= len(record):
        return ""
    value = record[index]
    return value if isinstance(value, str) else ""


def _locations(record: list[Any], index: int) -> list[str]:
    if index >= len(record) or not isinstance(record[index], list):
        return []
    names: list[str] = []
    for entry in record[index]:
        if isinstance(entry, list) and entry and isinstance(entry[0], str) and entry[0]:
            names.append(entry[0])
    return names


def _html_field(record: list[Any], index: int) -> str:
    """Decode a ``[null, "<html>"]`` field at ``index``, returning the HTML string."""
    if index >= len(record) or not isinstance(record[index], list):
        return ""
    pair = record[index]
    return pair[1] if len(pair) >= 2 and isinstance(pair[1], str) else ""


def extract_google_items(records: list[Any]) -> list[dict[str, Any]]:
    """Normalize the embedded job records into Irish opportunity dictionaries."""
    opportunities: list[dict[str, Any]] = []
    seen: set[str] = set()
    for record in records:
        if not isinstance(record, list):
            continue
        job_id = _string(record, 0)
        title = _string(record, 1).strip()
        if not job_id or not title:
            continue
        location = next((name for name in _locations(record, 9) if is_explicit_ireland_location(name)), "")
        if not location:
            continue
        job_url = _JOB_URL.format(job_id=job_id)
        if job_url in seen:
            continue
        seen.add(job_url)
        description = clean_html_description(_html_field(record, 10) + _html_field(record, 3) + _html_field(record, 4))
        opportunities.append(
            {
                "title": title,
                "company": _string(record, 7).strip() or "Google",
                "location": location,
                "employment_type": "See job post",
                "salary_text": extract_salary_from_context(description, title),
                "description": description or f"Google position: {title}. Location: {location}.",
                "url": job_url,
                "source": "Google",
            }
        )
    return opportunities

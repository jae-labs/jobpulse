"""PublicJobs.ie state careers portal scraper."""

from __future__ import annotations

import html
import re
from html.parser import HTMLParser
from urllib.parse import urljoin

from jobpulse_scraper.config.loader import PUBLICJOBS_URL
from jobpulse_scraper.contracts import SyncReport
from jobpulse_scraper.database.repository import save_jobs_batch, update_source_status
from jobpulse_scraper.engine.text_cleaner import clean_text
from jobpulse_scraper.network.http_client import fetch_page

_SKIP_TAGS = frozenset({"script", "style", "nav", "header", "footer"})


class _StripIgnoredTagsParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._skip_depth = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in _SKIP_TAGS:
            self._skip_depth += 1
        elif self._skip_depth == 0:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in _SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self.parts.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth == 0:
            self.parts.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if self._skip_depth == 0:
            self.parts.append(f"&#{name};")


def _strip_ignored_tags(raw_html: str) -> str:
    parser = _StripIgnoredTagsParser()
    parser.feed(raw_html)
    parser.close()
    return "".join(parser.parts)


def extract_publicjobs_detail(job_url: str, title: str) -> dict[str, str]:
    """Extract department, location, contract, and full role summary from a PublicJobs vacancy page."""
    try:
        jp = fetch_page(job_url)
        if not jp:
            return {}
        no_s = _strip_ignored_tags(jp)
        cl = clean_text(no_s)

        dept_m = re.search(
            r"Department/Authority\s+([^\n\r]+?)(?:Department/Authority Website|Working pattern|Advertising Date|County Location|Closing Date|$)",
            cl,
            re.IGNORECASE,
        )
        dept = dept_m.group(1).strip() if dept_m else ""
        if not dept or dept in {".", "-", "Public Sector"} or len(dept) < 2:
            dept = "PublicJobs.ie"

        loc_m = re.search(
            r"County Location\s+([^\n\r]+?)(?:Closing Date|Grade|Contract|$)",
            cl,
            re.IGNORECASE,
        )
        loc = loc_m.group(1).strip() if loc_m else "Ireland"

        type_m = re.search(
            r"Contract\s+([^\n\r]+?)(?:Type of role|Candidate Information Booklet|Find out more|Please note|Accessibility|$)",
            cl,
            re.IGNORECASE,
        )
        raw_type = type_m.group(1).strip() if type_m else "Permanent"
        raw_type_l = raw_type.lower()
        if "permanent" in raw_type_l:
            emp_type = "Permanent"
        elif "fixed term" in raw_type_l:
            emp_type = "Fixed Term"
        elif "specified purpose" in raw_type_l:
            emp_type = "Specified Purpose"
        elif "temporary" in raw_type_l:
            emp_type = "Temporary"
        elif "part" in raw_type_l:
            emp_type = "Part-Time"
        else:
            emp_type = raw_type[:20].strip() if raw_type else "Permanent"

        closing_m = re.search(
            r"Closing Date for Application\s+([^\n\r]+?)(?:Grade|Contract|$)",
            cl,
            re.IGNORECASE,
        )
        closing = closing_m.group(1).strip() if closing_m else ""

        desc_m = re.search(
            r"(?:Job summary|Role summary|About the role|Role description|Summary of role)\s*[:\n]?(.*?)(?:Statement on Accessibility|Statements of Accessibility|Campaign Information|Eligibility|How to Apply|Candidate Information Booklet|\Z)",
            cl,
            flags=re.IGNORECASE | re.DOTALL,
        )
        if desc_m:
            job_summary = desc_m.group(1).strip()
        else:
            job_summary = cl.strip()

        booklet_m = re.search(r'<a [^>]*href="([^"]+)"[^>]*>[^<]*Information Booklet[^<]*</a>', jp, re.IGNORECASE)
        booklet_url = urljoin(job_url, booklet_m.group(1)) if booklet_m else ""

        full_desc_parts = [
            f"Department / Authority: {dept}",
            f"Contract: {emp_type}" + (f" | Closing Date: {closing}" if closing else ""),
            f"Location: {loc}",
            f"\nRole Summary & Key Responsibilities:\n{job_summary}",
        ]
        if booklet_url:
            full_desc_parts.append(f"\nOfficial Candidate Information Booklet: {booklet_url}")

        return {
            "company": dept if dept != "Public Sector" else "PublicJobs.ie",
            "location": loc,
            "employment_type": emp_type,
            "description": "\n".join(full_desc_parts),
        }
    except Exception:
        return {}


def sync_publicjobs() -> SyncReport:
    """Scrape and evaluate vacancies from PublicJobs.ie."""
    page = fetch_page(PUBLICJOBS_URL)
    pattern = r'<div [^>]*data-title="([^"]+)".*?<a [^>]*href="([^"]*?/candidate/so/pm/[^"]+)"'
    opportunities = list(dict.fromkeys(re.findall(pattern, page, flags=re.IGNORECASE | re.DOTALL)))
    jobs_to_save = []
    for title, link in opportunities:
        title = html.unescape(re.sub(r"\s+", " ", title)).strip()
        full_url = urljoin(PUBLICJOBS_URL, html.unescape(link))
        detail = extract_publicjobs_detail(full_url, title)
        company = detail.get("company") or "PublicJobs.ie"
        loc = detail.get("location") or "Ireland - see job post"
        emp_type = detail.get("employment_type") or "Permanent / Specified Purpose"
        desc = (
            detail.get("description")
            or f"PublicJobs competition: {title}. See official competition booklet for details."
        )

        jobs_to_save.append(
            {
                "title": title,
                "company": company,
                "location": loc,
                "employment_type": emp_type,
                "description": desc,
                "url": full_url,
                "source": "PublicJobs.ie",
            }
        )

    found = save_jobs_batch(jobs_to_save, enrich=True)

    detail_msg = f"Read {len(opportunities)} opportunities; kept {found} opportunities with full specifications."
    update_source_status("PublicJobs.ie", "Synced", detail_msg, opportunities_found=found)
    return SyncReport(
        found, f"PublicJobs.ie: {found} opportunities added or updated with full specifications.", found=found
    )

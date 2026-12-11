"""Overture refresh uses the real local query while keeping public network I/O out of tests."""

import json

import duckdb
import pytest

from jobpulse_scraper.company_index import download

RELEASE = "2000-01-02.0"


@pytest.fixture
def local_overture(monkeypatch, tmp_path):
    connect = duckdb.connect
    source = tmp_path / "synthetic-places.parquet"
    with connect() as connection:
        connection.execute("""
            CREATE TABLE places AS
            SELECT id, {'primary': label} AS names, {'ymin': lat::DOUBLE, 'xmin': lon::DOUBLE} AS bbox,
                '[]' AS addresses, '[]' AS websites, 0.9::DOUBLE AS confidence,
                'open' AS operating_status, '[]' AS sources, 'office' AS basic_category, '[]' AS taxonomy
            FROM (VALUES
                ('inside', 'Café Example', 53.0, -6.0),
                ('outside-latitude', 'Example Outside', 56.0, -6.0),
                ('outside-longitude', 'Example East', 53.0, -4.0),
                ('unnamed', NULL, 53.0, -6.0)
            ) AS synthetic(id, label, lat, lon)
        """)
        connection.execute("COPY places TO ? (FORMAT PARQUET)", [str(source)])

    requested = []

    class LocalConnection:
        def __enter__(self):
            self.connection = connect()
            return self

        def __exit__(self, _exc_type, _exc, _traceback):
            self.connection.close()

        def execute(self, query, parameters=None):
            if query.startswith(("INSTALL httpfs", "SET s3_region", "SET http_timeout")):
                return None
            if parameters and parameters[0].startswith("s3://"):
                requested.extend(parameters)
                parameters = [str(source)]
            return self.connection.execute(query, parameters)

        def interrupt(self):
            self.connection.interrupt()

    monkeypatch.setattr(duckdb, "connect", LocalConnection)
    return requested


def test_refresh_writes_only_named_places_in_region(local_overture, tmp_path):
    target = tmp_path / "overture-ireland.jsonl"
    target.write_text('{"id":"previous"}\n')

    assert download.download_overture(tmp_path, RELEASE) == target

    assert local_overture == [
        f"s3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/*",
    ]
    text = target.read_text()
    assert "Café Example" in text
    (place,) = [json.loads(line) for line in text.splitlines()]
    assert (place["id"], place["name"], place["latitude"], place["longitude"]) == ("inside", "Café Example", 53, -6)
    assert not list(tmp_path.glob("*.partial"))


def test_oversized_refresh_keeps_the_previous_snapshot(local_overture, tmp_path, monkeypatch):
    target = tmp_path / "overture-ireland.jsonl"
    previous = '{"id":"previous"}\n'
    target.write_text(previous)
    monkeypatch.setattr(download, "MAX_DOWNLOAD", 64)

    with pytest.raises(ValueError, match="Regional Overture download exceeds"):
        download.download_overture(tmp_path, RELEASE)

    assert len(local_overture) == 1
    assert target.read_text() == previous
    assert not list(tmp_path.glob("*.partial"))

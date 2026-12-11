"""The scraper's service-role API must protect candidate data."""

import json
from http import HTTPStatus
from http.client import HTTPConnection, HTTPMessage
from http.server import ThreadingHTTPServer
from threading import Event, Lock, Thread
from unittest.mock import Mock

import pytest

from jobpulse_scraper.server import api


@pytest.fixture
def api_server(monkeypatch):
    """Exercise browser-shaped HTTP requests without database or scraper writes."""
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    monkeypatch.delenv("JOBPULSE_ALLOWED_ORIGIN", raising=False)
    monkeypatch.setattr(api, "GLOBAL_DATA_VERSION", 0)
    monkeypatch.setattr(api, "SYNC_LOCK", Lock())
    sync = Mock(return_value={"synced": True})
    database = Mock()
    database.table.return_value.select.return_value.order.return_value.execute.return_value.data = []
    monkeypatch.setattr(api, "synchronize", sync)
    monkeypatch.setattr(api, "get_supabase", database)
    monkeypatch.setattr(api.ApiHandler, "log_message", lambda *args: None)
    server = ThreadingHTTPServer(("127.0.0.1", 0), api.ApiHandler)
    thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
    thread.start()
    try:
        yield server.server_address, sync, database
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def http_request(address, method, path, headers, body=None):
    connection = HTTPConnection(*address, timeout=2)
    try:
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        connection.close()


def request_api(address, method, path, headers):
    status, response_headers, _ = http_request(address, method, path, headers, "{}" if method == "POST" else None)
    return status, response_headers


def test_concurrent_sync_is_rejected_and_next_sync_can_run(api_server):
    address, sync, _ = api_server
    started, release = Event(), Event()

    def blocking_sync(**kwargs):
        started.set()
        assert release.wait(timeout=2)
        return {"synced": True}

    sync.side_effect = blocking_sync
    first = Thread(target=request_api, args=(address, "POST", "/api/sync", {}))
    first.start()
    try:
        assert started.wait(timeout=1)
        status, _ = request_api(address, "POST", "/api/sync", {})
        assert status == HTTPStatus.CONFLICT
        assert sync.call_count == 1
    finally:
        release.set()
        first.join(timeout=2)
    sync.side_effect = None
    status, _ = request_api(address, "POST", "/api/sync", {})
    assert status == HTTPStatus.OK
    assert sync.call_count == 2


@pytest.mark.parametrize("persisted,status", [(0, HTTPStatus.SERVICE_UNAVAILABLE), (2, HTTPStatus.MULTI_STATUS)])
def test_incomplete_ingestion_is_not_reported_as_success(api_server, persisted, status):
    address, sync, _ = api_server
    sync.return_value = {"status": "incomplete", "added": persisted, "failed_sources": 1}
    actual, _ = request_api(address, "POST", "/api/sync", {})
    assert actual == status


@pytest.mark.parametrize(
    "origin",
    [
        "https://attacker.ngrok-free.app",
        "https://attacker.example",
        "http://localhost:5173.attacker.example",
        "http://localhost:5174",
        "null",
        "",
    ],
)
@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", "/api/sync"),
        ("GET", "/api/sources"),
        ("POST", "/api/crawl/enqueue"),
        ("GET", "/api/crawl/runs"),
        ("GET", "/api/crawl/requests"),
    ],
)
def test_untrusted_loopback_browser_cannot_access_api(api_server, origin, method, path):
    address, sync, database = api_server
    status, headers = request_api(address, method, path, {"Origin": origin, "Content-Type": "text/plain"})
    assert status == HTTPStatus.UNAUTHORIZED
    assert "Access-Control-Allow-Origin" not in headers
    sync.assert_not_called()
    database.assert_not_called()


def test_untrusted_preflight_is_rejected(api_server):
    address, sync, database = api_server
    status, headers = request_api(
        address,
        "OPTIONS",
        "/api/sync",
        {"Origin": "https://attacker.ngrok-free.app", "Access-Control-Request-Method": "POST"},
    )
    assert status == HTTPStatus.FORBIDDEN
    assert "Access-Control-Allow-Origin" not in headers
    sync.assert_not_called()
    database.assert_not_called()


@pytest.mark.parametrize("origin", [None, "http://localhost:5173", "http://127.0.0.1:5173"])
def test_local_browser_and_cli_can_sync_without_token(api_server, origin):
    address, sync, _ = api_server
    status, headers = request_api(address, "POST", "/api/sync", {} if origin is None else {"Origin": origin})
    assert status == HTTPStatus.OK
    assert headers.get("Access-Control-Allow-Origin") == origin
    sync.assert_called_once_with(employer=None, limit=None, full=True)


@pytest.mark.parametrize("authorization", [None, "Bearer wrong", "secret", "Bearer secret"])
def test_configured_origin_requires_valid_bearer_token(api_server, monkeypatch, authorization):
    address, sync, _ = api_server
    monkeypatch.setenv("JOBPULSE_ALLOWED_ORIGIN", "https://dashboard.example")
    monkeypatch.setenv("JOBPULSE_API_TOKEN", "secret")
    headers = {"Origin": "https://dashboard.example"}
    if authorization is not None:
        headers["Authorization"] = authorization
    status, response_headers = request_api(address, "POST", "/api/sync", headers)
    assert response_headers["Access-Control-Allow-Origin"] == "https://dashboard.example"
    assert status == (HTTPStatus.OK if authorization == "Bearer secret" else HTTPStatus.UNAUTHORIZED)
    assert sync.call_count == (1 if authorization == "Bearer secret" else 0)


def test_configured_external_origin_cannot_use_loopback_bypass(api_server, monkeypatch):
    address, sync, _ = api_server
    monkeypatch.setenv("JOBPULSE_ALLOWED_ORIGIN", "https://dashboard.example")
    status, _ = request_api(address, "POST", "/api/sync", {"Origin": "https://dashboard.example"})
    assert status == HTTPStatus.UNAUTHORIZED
    sync.assert_not_called()


def test_valid_token_cannot_bypass_untrusted_origin(api_server, monkeypatch):
    address, sync, _ = api_server
    monkeypatch.setenv("JOBPULSE_API_TOKEN", "secret")
    status, _ = request_api(
        address, "POST", "/api/sync", {"Origin": "https://attacker.ngrok-free.app", "Authorization": "Bearer secret"}
    )
    assert status == HTTPStatus.UNAUTHORIZED
    sync.assert_not_called()


@pytest.mark.parametrize(
    "token,authorization,allowed", [("", "", False), ("secret", "", False), ("secret", "Bearer secret", True)]
)
def test_non_loopback_client_requires_token(monkeypatch, token, authorization, allowed):
    monkeypatch.setenv("JOBPULSE_API_TOKEN", token)
    handler = object.__new__(api.ApiHandler)
    handler.headers = HTTPMessage()
    handler.headers["Authorization"] = authorization
    handler.client_address = ("192.0.2.1", 12345)
    assert handler._authorized() is allowed


@pytest.mark.parametrize(
    "host,forwarded",
    [
        ("127.0.0.1:8000", {"X-Forwarded-For": "203.0.113.7"}),
        ("127.0.0.1:8000", {"Forwarded": "for=203.0.113.7"}),
        ("127.0.0.1:8000", {"X-Real-IP": "203.0.113.7"}),
        ("127.0.0.1:8000", {"X-Forwarded-Host": "attacker.ngrok-free.app"}),
        ("attacker.ngrok-free.app", {}),
        ("", {}),
    ],
)
def test_loopback_trust_is_revoked_behind_a_proxy(monkeypatch, host, forwarded):
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    handler = object.__new__(api.ApiHandler)
    handler.headers = HTTPMessage()
    if host:
        handler.headers["Host"] = host
    for name, value in forwarded.items():
        handler.headers[name] = value
    handler.client_address = ("127.0.0.1", 12345)
    assert handler._authorized() is False


def test_direct_loopback_without_proxy_headers_is_trusted(monkeypatch):
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    handler = object.__new__(api.ApiHandler)
    handler.headers = HTTPMessage()
    handler.headers["Host"] = "127.0.0.1:8000"
    handler.client_address = ("127.0.0.1", 12345)
    assert handler._authorized() is True


def test_forwarded_loopback_request_requires_token(api_server):
    address, _sync, database = api_server
    status, _ = request_api(address, "GET", "/api/sources", {"X-Forwarded-For": "203.0.113.7"})
    assert status == HTTPStatus.UNAUTHORIZED
    database.assert_not_called()


def test_profile_read_requires_authorization(monkeypatch) -> None:
    monkeypatch.setenv("JOBPULSE_API_TOKEN", "secret")
    monkeypatch.setattr(api, "get_supabase", Mock(side_effect=AssertionError("database must not be read")))
    handler = object.__new__(api.ApiHandler)
    handler.path = "/api/profile"
    handler.headers = HTTPMessage()
    handler.client_address = ("192.0.2.1", 12345)
    handler.send_json = Mock()

    handler.do_GET()

    handler.send_json.assert_called_once_with({"error": "Authorization required"}, HTTPStatus.UNAUTHORIZED)


def test_catalog_rejects_candidate_domain_filter(monkeypatch) -> None:
    client = Mock()
    monkeypatch.setattr(api, "get_supabase", lambda: client)
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    handler = object.__new__(api.ApiHandler)
    handler.path = "/api/jobs?domain=Engineering"
    handler.headers = HTTPMessage()
    handler.headers["Host"] = "127.0.0.1:8000"
    handler.client_address = ("127.0.0.1", 12345)
    handler.send_json = Mock()

    handler.do_GET()

    assert handler.send_json.call_args.args[1] == HTTPStatus.BAD_REQUEST
    client.table.return_value.select.return_value.execute.assert_not_called()


def test_profile_endpoint_is_not_available(monkeypatch) -> None:
    monkeypatch.setattr(api, "get_supabase", Mock())
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    handler = object.__new__(api.ApiHandler)
    handler.path = "/api/profile"
    handler.headers = HTTPMessage()
    handler.headers["Host"] = "127.0.0.1:8000"
    handler.client_address = ("127.0.0.1", 12345)
    handler.send_json = Mock()
    handler.do_GET()
    handler.send_json.assert_called_once_with({"error": "Not found"}, HTTPStatus.NOT_FOUND)


def test_catalog_rejects_candidate_status_filter(monkeypatch) -> None:
    client = Mock()
    monkeypatch.setattr(api, "get_supabase", lambda: client)
    monkeypatch.delenv("JOBPULSE_API_TOKEN", raising=False)
    handler = object.__new__(api.ApiHandler)
    handler.path = "/api/jobs?status=applied"
    handler.headers = HTTPMessage()
    handler.headers["Host"] = "127.0.0.1:8000"
    handler.client_address = ("127.0.0.1", 12345)
    handler.send_json = Mock()
    handler.do_GET()
    assert handler.send_json.call_args.args[1] == HTTPStatus.BAD_REQUEST
    client.table.assert_not_called()


def test_public_catalog_page_keeps_deterministic_order_and_its_size_cap(api_server):
    address, _, database = api_server
    query = Mock()
    database.return_value.table.return_value.select.return_value = query
    query.order.return_value = query
    query.range.return_value = query
    query.execute.return_value.data = [{"id": 41, "title": "Synthetic Engineer"}]

    status, _, body = http_request(address, "GET", "/api/jobs?limit=900&offset=8", {})

    assert status == HTTPStatus.OK
    assert json.loads(body) == [{"id": 41, "title": "Synthetic Engineer"}]
    database.return_value.table.assert_called_once_with("jobs")
    assert query.order.call_args_list == [(("last_seen_at",), {"desc": True}), (("id",), {"desc": True})]
    query.range.assert_called_once_with(8, 107)


def test_missing_catalog_job_returns_a_not_found_response(api_server):
    address, _, database = api_server
    select = database.return_value.table.return_value.select
    select.return_value.eq.return_value.limit.return_value.execute.return_value.data = []

    status, _, body = http_request(address, "GET", "/api/jobs/404", {})

    assert status == HTTPStatus.NOT_FOUND
    assert json.loads(body) == {"error": "Job not found"}
    select.return_value.eq.assert_called_once_with("id", 404)


def test_enqueue_accepts_valid_crawl_parameters_exactly_once(api_server, monkeypatch):
    from jobpulse_scraper.runtime import queue

    address, sync, _ = api_server
    worker = object()
    monkeypatch.setattr(queue, "CrawlQueue", lambda: worker)
    enqueue = Mock(return_value=4)
    monkeypatch.setattr(queue, "enqueue_configured", enqueue)

    status, _, body = http_request(
        address,
        "POST",
        "/api/crawl/enqueue",
        {"Content-Type": "application/json"},
        json.dumps({"employer": "Synthetic Employer", "limit": 4}),
    )

    assert status == HTTPStatus.ACCEPTED
    assert json.loads(body) == {"queued": 4}
    enqueue.assert_called_once_with(worker, "Synthetic Employer", 4)
    sync.assert_not_called()


@pytest.mark.parametrize("payload", [{"limit": True}, {"limit": 1001}, {"employer": "  "}])
def test_enqueue_invalid_parameters_do_not_construct_a_worker(api_server, monkeypatch, payload):
    from jobpulse_scraper.runtime import queue

    address, _, _ = api_server
    factory = Mock(side_effect=AssertionError("Invalid input must not construct a worker"))
    monkeypatch.setattr(queue, "CrawlQueue", factory)

    status, _, body = http_request(
        address, "POST", "/api/crawl/enqueue", {"Content-Type": "application/json"}, json.dumps(payload)
    )

    assert status == HTTPStatus.BAD_REQUEST
    assert json.loads(body) == {"error": "Invalid crawl parameters"}
    factory.assert_not_called()


def test_sync_failure_does_not_expose_provider_error_or_stop_the_next_request(api_server):
    address, sync, _ = api_server
    sync.side_effect = [
        RuntimeError("internal provider diagnostics"),
        {"status": "complete", "added": 1},
    ]

    failure, _, failure_body = http_request(address, "POST", "/api/sync", {}, "{}")
    retry, _, retry_body = http_request(address, "POST", "/api/sync", {}, "{}")

    assert failure == HTTPStatus.INTERNAL_SERVER_ERROR
    assert "persisted vacancies were retained" in json.loads(failure_body)["error"]
    assert b"internal provider diagnostics" not in failure_body
    assert retry == HTTPStatus.OK
    assert json.loads(retry_body) == {"status": "complete", "added": 1}


def test_dashboard_count_is_independent_of_the_configured_employer_count(api_server, monkeypatch):
    address, _, database = api_server
    monkeypatch.setattr(
        api,
        "get_employers_tuples",
        lambda: [
            ("Synthetic Research", "Research", 50, "https://research.example.invalid"),
            ("Synthetic Works", "Operations", 55, "https://works.example.invalid"),
        ],
    )
    select = database.return_value.table.return_value.select
    select.return_value.execute.return_value.count = 7

    status, _, body = http_request(address, "GET", "/api/dashboard", {})

    assert status == HTTPStatus.OK
    assert json.loads(body) == {"total": 7, "employers": 2}
    database.return_value.table.assert_called_once_with("jobs")
    select.assert_called_once_with("id", count=api.CountMethod.exact, head=True)

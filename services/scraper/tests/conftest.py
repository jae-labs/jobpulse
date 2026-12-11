"""Keep scraper tests isolated from operator credentials and persisted cooldowns."""

import pytest


@pytest.fixture(autouse=True)
def isolate_provider_environment(monkeypatch):
    # Empty values also prevent dotenv from reloading hosted settings in child processes.
    for key in ("GEOAPIFY_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.setenv(key, "")


@pytest.fixture(autouse=True)
def isolate_http_cooldown_state(tmp_path, monkeypatch):
    """Keep the durable host-cooldown ledger out of the developer checkout.

    The request gate persists 401/403/429/503 cooldowns to ``.backups/``. Without
    isolation, one test that mocks a blocked response poisons the developer's real
    state file and makes later runs fail with a spurious local cooldown.
    """
    from jobpulse_scraper.network import request_policy

    monkeypatch.setattr(request_policy, "STATE_PATH", tmp_path / "http-cooldowns.json")
    request_policy.gate.last_started.clear()
    yield
    request_policy.gate.last_started.clear()

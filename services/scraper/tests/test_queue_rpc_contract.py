"""Queue RPCs own lease fencing and retry state, not the workers calling them."""

from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, call

import pytest

from jobpulse_scraper.runtime import queue as runtime


@pytest.fixture
def rpc(monkeypatch):
    client = MagicMock()
    monkeypatch.setattr(runtime, "get_supabase", lambda: client)
    return client.rpc


@pytest.fixture
def task():
    return runtime.CrawlTask(
        id="task-1", source_key="source-1", target={"board_id": 42}, lease_token="lease-1", attempt=1
    )


def test_enqueue_maps_the_source_and_preserves_priority(rpc):
    rpc.return_value.execute.return_value.data = 123
    target = {"url": "https://example.test/jobs"}
    assert runtime.CrawlQueue().enqueue("source-1", target, priority=14) == "123"
    rpc.assert_called_once_with("enqueue_crawl", {"p_source_key": "source-1", "p_target": target, "p_priority": 14})


def test_claim_without_due_work_returns_none_and_validates_claimed_task(rpc, task):
    response = rpc.return_value.execute.return_value
    response.data = []
    queue = runtime.CrawlQueue()
    assert queue.claim(90) is None
    response.data = [task.model_dump()]
    assert queue.claim(90) == task
    assert rpc.call_args_list == [call("claim_crawl", {"p_lease_seconds": 90})] * 2


def test_renew_only_accepts_a_confirmed_current_lease(rpc, task):
    response = rpc.return_value.execute.return_value
    queue = runtime.CrawlQueue()
    response.data = True
    assert queue.renew(task, 90)
    response.data = False
    assert not queue.renew(task, 90)
    assert (
        rpc.call_args_list
        == [
            call(
                "renew_crawl",
                {
                    "p_task_id": task.id,
                    "p_token": task.lease_token,
                    "p_lease_seconds": 90,
                },
            )
        ]
        * 2
    )


def test_finish_sends_retry_timestamp_only_after_a_positive_delay(rpc, task):
    rpc.return_value.execute.return_value.data = True
    queue = runtime.CrawlQueue()
    failure = {"status": "failed", "retry_after_seconds": 120}
    start = datetime.now(UTC)
    assert queue.finish(task, failure)
    stop = datetime.now(UTC)
    args = rpc.call_args.args[1]
    assert rpc.call_args.args[0] == "finish_crawl"
    assert args["p_status"] == "incomplete"
    assert args["p_task_id"] == task.id
    assert args["p_token"] == task.lease_token
    assert args["p_result"] == failure
    retry_at = datetime.fromisoformat(args["p_retry_at"])
    assert start + timedelta(seconds=120) <= retry_at <= stop + timedelta(seconds=120)

    assert queue.finish(task, {"status": "complete"})
    assert rpc.call_args.args[1]["p_status"] == "complete"
    assert rpc.call_args.args[1]["p_retry_at"] is None

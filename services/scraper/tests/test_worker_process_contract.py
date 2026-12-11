"""The process boundary preserves retry and source isolation contracts."""

from unittest.mock import Mock, call

import pytest

from jobpulse_scraper.database.ingestion import IngestionIncompleteError
from jobpulse_scraper.network.experience import run_identity, run_key
from jobpulse_scraper.network.ledger import source_key
from jobpulse_scraper.runtime import process_execution, queue
from jobpulse_scraper.runtime.lease import Lease, active_lease, active_snapshot


def test_worker_reports_partial_results_and_isolates_each_task(monkeypatch):
    partial = queue.CrawlTask(
        id="job-partial", lease_token="lease-partial", source_key="source-a", attempt=1, target={}
    )
    complete = queue.CrawlTask(
        id="job-complete", lease_token="lease-complete", source_key="source-b", attempt=1, target={}
    )
    connection = Mock()
    connection.recv.side_effect = [partial.model_dump(), complete.model_dump(), None]

    def execute(task):
        assert active_lease.get() == Lease(task.id, task.lease_token)
        assert active_snapshot.get() is None
        assert source_key.get() == task.source_key
        assert run_key.get() == run_identity(task.id, task.lease_token)
        assert task.lease_token not in run_key.get()
        active_snapshot.set("temp-snapshot")
        if task == partial:
            raise IngestionIncompleteError(persisted=4, failed=2, vectors_pending=1)
        return {"status": "complete", "persisted": 3}

    monkeypatch.setattr(queue, "execute_task", execute)
    monkeypatch.setattr(process_execution.os, "setsid", Mock(), raising=False)
    initial_context = (active_lease.get(), active_snapshot.get(), source_key.get(), run_key.get())
    process_execution._serve(connection)

    assert connection.send.call_args_list == [
        call({"status": "incomplete", "persisted": 4, "failed_writes": 2, "vectors_pending": 1}),
        call({"status": "complete", "persisted": 3}),
    ]
    assert (active_lease.get(), active_snapshot.get(), source_key.get(), run_key.get()) == initial_context
    connection.close.assert_called_once_with()


@pytest.mark.parametrize(
    ("failure", "error_code"),
    [
        (RuntimeError("an internal diagnostic"), "source_execution_failed"),
        (None, "task_result_budget_exceeded"),
    ],
)
def test_worker_uses_bounded_retryable_response_without_internal_details(monkeypatch, failure, error_code):
    task = queue.CrawlTask(
        id="job-failure", lease_token="lease-synthetic", source_key="source-synthetic", attempt=1, target={}
    )
    connection = Mock()
    connection.recv.side_effect = [task.model_dump(), EOFError]
    execute = Mock(side_effect=failure, return_value={"status": "complete", "details": "x" * 32768})
    monkeypatch.setattr(queue, "execute_task", execute)
    monkeypatch.setattr(process_execution.os, "setsid", Mock(), raising=False)

    process_execution._serve(connection)

    execute.assert_called_once_with(task)
    connection.send.assert_called_once_with({"status": "incomplete", "error_code": error_code})
    connection.close.assert_called_once_with()

"""Regression tests for the review findings ledger."""

from __future__ import annotations

import json
import multiprocessing
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import review_state


def _hold_reject(scope: str, entered, release) -> None:
    original_save = review_state.save

    def blocked_save(path, ledger):
        entered.set()
        if not release.wait(5):
            raise RuntimeError("timed out waiting to release the ledger save")
        original_save(path, ledger)

    with patch.object(review_state, "save", blocked_save):
        args = review_state.build_parser().parse_args(
            ["reject", "RV-1", "--reason", "not an issue", "--scope", scope]
        )
        review_state.run(args)


def _link_after_start(scope: str, started) -> None:
    started.set()
    args = review_state.build_parser().parse_args(
        ["link", "RV-1", "--thread", "thread-1", "--scope", scope]
    )
    review_state.run(args)


class ReviewStateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.original_cwd = Path.cwd()
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        os.chdir(self.root)
        subprocess.run(["git", "init", "-q"], check=True)
        subprocess.run(["git", "config", "user.name", "Review Test"], check=True)
        subprocess.run(["git", "config", "user.email", "review@example.test"], check=True)
        (self.root / "code.py").write_text("old_call()\nnew_call()\n", encoding="utf-8")
        self.commit()

    def tearDown(self) -> None:
        os.chdir(self.original_cwd)
        self.temp_dir.cleanup()

    def commit(self) -> str:
        subprocess.run(["git", "add", "code.py"], check=True)
        subprocess.run(["git", "commit", "-qm", "update fixture"], check=True)
        return subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()

    def raw_finding(self, anchor: str = "old_call()", **changes):
        finding = {
            "file": "code.py",
            "key": "example-problem",
            "anchor": anchor,
            "title": "Example finding",
            "details": "A concrete behavior is wrong.",
            "tag": "bug",
            "severity": 2,
            "confidence": 9,
            "start_line": 1,
        }
        finding.update(changes)
        return finding

    def parse(self, anchor: str = "old_call()", **changes):
        return review_state.parse_finding(self.raw_finding(anchor, **changes), 0)

    def empty_ledger(self):
        return {"version": 1, "scope": "test", "round": 0, "findings": []}

    def test_tag_type_error_is_reported_as_validation_error(self):
        with self.assertRaisesRegex(review_state.LedgerError, "tag.*must be one of"):
            self.parse(tag=[])

    def test_equivalent_paths_have_one_canonical_identity(self):
        canonical = self.parse(file="code.py")
        dotted = self.parse(file="./code.py")
        self.assertEqual(canonical["file"], "code.py")
        self.assertEqual(canonical["fingerprint"], dotted["fingerprint"])

    def test_removed_anchor_stays_open_until_thread_is_resolved(self):
        removed = self.parse("deleted_call()", removed_code=True)
        ledger = self.empty_ledger()
        result = review_state.record(ledger, [removed], 7, "a" * 40)
        entry = ledger["findings"][0]
        self.assertEqual(result["new"][0]["id"], entry["id"])
        self.assertEqual(review_state.reconcile(ledger)["needs_review"][0]["id"], entry["id"])
        self.assertEqual(entry["status"], review_state.OPEN)
        entry["thread"] = "thread-removed"
        settled = review_state.apply_threads(
            ledger, [{"thread": "thread-removed", "resolved": True, "resolved_by": "author"}], review_state._located
        )
        self.assertEqual(settled["ambiguous"][0]["id"], entry["id"])
        self.assertEqual(entry["status"], review_state.OPEN)

    def test_removed_file_can_be_canonicalized_but_paths_outside_repo_are_rejected(self):
        (self.root / "code.py").unlink()
        finding = self.parse("deleted_call()", file="./code.py", removed_code=True)
        self.assertEqual(finding["file"], "code.py")
        with self.assertRaisesRegex(review_state.LedgerError, "leaves the repository"):
            self.parse(file="../outside.py")

    def test_automatic_reopen_clears_old_resolution(self):
        ledger = self.empty_ledger()
        finding = self.parse()
        review_state.record(ledger, [finding], 7, "a" * 40)
        entry = ledger["findings"][0]
        review_state.resolve(ledger, entry, review_state.FIXED, "operator", "fixed")
        result = review_state.record(ledger, [finding], 7, "b" * 40)
        self.assertEqual(entry["reopened"], 1)
        self.assertIsNone(result["reopened"][0]["resolution"])

    def test_reopened_finding_is_detached_from_its_resolved_thread(self):
        ledger = self.empty_ledger()
        finding = self.parse()
        review_state.record(ledger, [finding], 7, "a" * 40)
        entry = ledger["findings"][0]
        entry["thread"] = "thread-1"
        review_state.resolve(ledger, entry, review_state.FIXED, "operator", "fixed")
        review_state.record(ledger, [finding], 7, "b" * 40)
        self.assertIsNone(entry["thread"])
        old_snapshot = review_state.apply_threads(
            ledger, [{"thread": "thread-1", "resolved": True, "resolved_by": "author"}], review_state._located
        )
        self.assertEqual(old_snapshot["unknown"], ["thread-1"])
        self.assertEqual(entry["status"], review_state.OPEN)
        review_state.link(ledger, entry, "thread-2")
        new_resolution = review_state.apply_threads(
            ledger, [{"thread": "thread-2", "resolved": True, "resolved_by": "author"}], review_state._located
        )
        self.assertEqual(new_resolution["rejected"][0]["id"], entry["id"])

    def test_matched_findings_retain_earlier_rejected_identity(self):
        ledger = self.empty_ledger()
        old = self.parse("old_call()")
        review_state.record(ledger, [old], 7, "a" * 40)
        entry = ledger["findings"][0]
        review_state.resolve(ledger, entry, review_state.REJECTED, "operator", "not a defect")
        moved = self.parse("new_call()", matches=entry["id"])
        review_state.record(ledger, [moved], 7, "b" * 40)
        replay = review_state.record(ledger, [old], 7, "c" * 40)
        self.assertEqual(replay["suppressed"][0]["id"], entry["id"])

    def test_unlinked_open_finding_remains_eligible_for_thread_delivery(self):
        ledger = self.empty_ledger()
        finding = self.parse()
        review_state.record(ledger, [finding], 7, "a" * 40)
        second = review_state.record(ledger, [finding], 7, "b" * 40)
        self.assertEqual(len(second["still_open"]), 1)
        self.assertIsNone(second["still_open"][0]["thread"])
        entry = ledger["findings"][0]
        review_state.link(ledger, entry, "thread-1")
        third = review_state.record(ledger, [finding], 7, "c" * 40)
        self.assertEqual(len(third["still_open"]), 1)
        self.assertEqual(third["still_open"][0]["thread"], "thread-1")

    def test_record_rechecks_head_after_reading_stdin(self):
        reviewed = review_state._git("rev-parse", "HEAD")

        class MovingInput:
            def read(self):
                (self.root / "code.py").write_text("old_call()\nnew_call()\n# moved\n")
                self.commit()
                return json.dumps([self.raw_finding()])

        moving_input = MovingInput()
        moving_input.root = self.root
        moving_input.commit = self.commit
        moving_input.raw_finding = self.raw_finding
        args = review_state.build_parser().parse_args(
            ["record", "--reviewed", reviewed, "--scope", "test", "--allow-dirty"]
        )
        with patch.object(review_state.sys, "stdin", moving_input):
            with self.assertRaisesRegex(review_state.LedgerError, "branch moved"):
                review_state.run(args)
        self.assertEqual(review_state.load(review_state._ledger_path("test"), "test")["round"], 0)

    def test_record_rechecks_cleanliness_after_reading_stdin(self):
        reviewed = review_state._git("rev-parse", "HEAD")

        class DirtyInput:
            def read(self):
                (self.root / "code.py").write_text("old_call()\nnew_call()\n# dirty\n")
                return json.dumps([self.raw_finding()])

        dirty_input = DirtyInput()
        dirty_input.root = self.root
        dirty_input.raw_finding = self.raw_finding
        args = review_state.build_parser().parse_args(
            ["record", "--reviewed", reviewed, "--scope", "dirty-test"]
        )
        with patch.object(review_state.sys, "stdin", dirty_input):
            with self.assertRaisesRegex(review_state.LedgerError, "uncommitted changes"):
                review_state.run(args)
        self.assertEqual(
            review_state.load(review_state._ledger_path("dirty-test"), "dirty-test")["round"], 0
        )

    def test_mutations_hold_lock_from_load_through_save(self):
        scope = "lock-test"
        ledger = self.empty_ledger()
        ledger["scope"] = review_state._scope_name(scope)
        ledger["findings"] = [
            {
                "id": "RV-1",
                "file": "code.py",
                "title": "Example",
                "details": "A concrete behavior is wrong.",
                "tag": "bug",
                "severity": 2,
                "confidence": 9,
                "start_line": 1,
                "end_line": 1,
                "status": review_state.OPEN,
                "seen": 1,
                "reopened": 0,
                "anchor": ["old_call()"],
                "fingerprint": "identity",
                "problem_key": "example-problem",
                "proposal": None,
            }
        ]
        ledger_path = review_state._ledger_path(scope)
        review_state.save(ledger_path, ledger)
        context = multiprocessing.get_context("fork")
        entered, release, started = context.Event(), context.Event(), context.Event()
        reject = context.Process(target=_hold_reject, args=(scope, entered, release))
        link = context.Process(target=_link_after_start, args=(scope, started))
        reject.start()
        self.assertTrue(entered.wait(5))
        link.start()
        self.assertTrue(started.wait(5))
        release.set()
        reject.join(5)
        link.join(5)
        self.assertEqual(reject.exitcode, 0)
        self.assertEqual(link.exitcode, 0)
        updated = review_state.load(ledger_path, review_state._scope_name(scope))["findings"][0]
        self.assertEqual(updated["status"], review_state.REJECTED)
        self.assertEqual(updated["thread"], "thread-1")


if __name__ == "__main__":
    unittest.main()

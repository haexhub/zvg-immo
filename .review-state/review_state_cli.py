"""Command-line parser and status formatting for review_state.py."""

from __future__ import annotations

import argparse
from typing import Any


def build_parser(description: str = "Review findings ledger") -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--scope", help="ledger name; default: the current branch")
    parser = argparse.ArgumentParser(
        description=description, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("prior", "status", "forget"):
        sub.add_parser(name, parents=[common])
    for name in ("reconcile", "record", "threads"):
        cmd = sub.add_parser(name, parents=[common])
        cmd.add_argument(
            "--allow-dirty", action="store_true", help="compare with files that are not committed"
        )
        if name == "record":
            cmd.add_argument("--min-confidence", type=int, default=7)
            cmd.add_argument(
                "--reviewed",
                required=True,
                metavar="SHA",
                help="the commit the review was made against",
            )
    link = sub.add_parser("link", parents=[common])
    link.add_argument("id")
    link.add_argument("--thread", required=True)
    for name in ("reject", "fix", "reopen"):
        cmd = sub.add_parser(name, parents=[common])
        cmd.add_argument("id")
        cmd.add_argument("--by", help="who decided; default: git user.name")
        if name != "reopen":
            cmd.add_argument("--reason", required=name == "reject", default="")
    return parser


def status_lines(ledger: dict[str, Any]) -> str:
    rows = [f"scope {ledger['scope']}, round {ledger['round']}"]
    for entry in ledger["findings"]:
        resolution = entry.get("resolution")
        why = f" ({resolution['by']}: {resolution['reason']})" if resolution else ""
        where = f"{entry['file']}:{entry['start_line']}"
        rows.append(
            f"{entry['id']}  {entry['status']:<8} s{entry['severity']} "
            f"{where}  {entry['title']}{why}"
        )
    return "\n".join(rows)

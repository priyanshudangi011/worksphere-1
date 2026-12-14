import argparse
import sqlite3
import sys
from datetime import UTC, date, datetime
from pathlib import Path

from .processing import ExportError, process_export


def _report_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError
        return parsed
    except ValueError:
        raise argparse.ArgumentTypeError("use YYYY-MM-DD") from None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Process a WorkSphere task-activity CSV export.")
    parser.add_argument("source", type=Path, help="UTF-8 CSV export")
    parser.add_argument("--output", type=Path, required=True, help="New directory for generated reports")
    parser.add_argument("--organization-id", required=True)
    parser.add_argument("--as-of", type=_report_date, default=datetime.now(UTC).date())
    parser.add_argument("--skip-invalid", action="store_true", help="Collect malformed rows in rejected.csv")
    args = parser.parse_args(argv)

    try:
        with args.source.open(encoding="utf-8-sig", newline=None) as source:
            summary = process_export(source, args.output, organization_id=args.organization_id,
                                     as_of=args.as_of, skip_invalid=args.skip_invalid)
    except ExportError as error:
        print(f"Export failed: {error}", file=sys.stderr)
        return 1
    except UnicodeError:
        print("Export failed: input must be valid UTF-8.", file=sys.stderr)
        return 1
    except FileExistsError:
        print("Export failed: report output directory already exists.", file=sys.stderr)
        return 1
    except (OSError, sqlite3.Error):
        print("Export failed: check input permissions, output permissions, and available disk space.", file=sys.stderr)
        return 1
    print(f"Reports written for {summary['task_count']} tasks. Rejected rows: {summary['rejected_rows']}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

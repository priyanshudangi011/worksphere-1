import csv
import io
import json
from datetime import date
from pathlib import Path

import pytest
from task_activity import ExportError, process_export, processing
from task_activity.__main__ import main
from task_activity.processing import INPUT_FIELDS, MAX_LINE_CHARS

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
OPTIONS = {"organization_id": "org-demo", "as_of": date(2026, 12, 11)}
BASE_ROW = (
    "org-demo", "task-1", "member-a", "IN_PROGRESS", "2026-12-08T08:00:00Z",
    "2026-12-10T08:00:00Z", "2026-12-09", "",
)


def _source(*rows, header=INPUT_FIELDS) -> io.StringIO:
    source = io.StringIO()
    csv.writer(source).writerows((header, *rows))
    source.seek(0)
    return source


def _row(**changes) -> list[str]:
    base = {**dict(zip(INPUT_FIELDS, BASE_ROW, strict=True)), **changes}
    return [base[field] for field in INPUT_FIELDS]


def test_sample_matches_expected_report_files(tmp_path):
    with (EXAMPLES / "task_activity.csv").open(encoding="utf-8", newline=None) as source:
        result = process_export(source, tmp_path / "report", **OPTIONS, skip_invalid=True)

    assert result["task_count"] == 5
    assert result["completed_tasks"] == 3
    assert result["overdue_tasks"] == 1
    assert result["completion_rate"] == 60.0
    assert result["average_cycle_time_hours"] == 48.0
    assert result["on_time_completion_rate"] == 50.0
    assert result["duplicate_rows"] == result["superseded_rows"] == result["after_cutoff_rows"] == 1
    for expected in sorted((EXAMPLES / "expected").iterdir()):
        actual = tmp_path / "report" / expected.name
        assert actual.read_text(encoding="utf-8") == expected.read_text(encoding="utf-8")


def test_empty_export_and_blank_lines_have_no_undefined_percentages(tmp_path):
    source = _source([])
    result = process_export(source, tmp_path / "report", **OPTIONS)
    report = json.loads((tmp_path / "report" / "report.json").read_text())
    assert result["input_rows"] == result["completion_rate"] == 0
    assert result["average_cycle_time_hours"] is None
    assert result["on_time_completion_rate"] is None
    assert report["assignees"] == report["overdue_tasks"] == []


def test_reads_a_non_seekable_source_in_bounded_chunks(tmp_path):
    class OnePassInput(io.StringIO):
        def seek(self, *_args):
            raise AssertionError("input cannot be rewound")

        def read(self, *_args):
            raise AssertionError("input must be read incrementally")

        def readline(self, size=-1):
            assert 0 < size <= MAX_LINE_CHARS + 1
            return super().readline(size)

    source = OnePassInput(_source(BASE_ROW).getvalue())
    assert process_export(source, tmp_path / "report", **OPTIONS)["overdue_tasks"] == 1


def test_last_eligible_snapshot_controls_owner_and_reopened_status(tmp_path):
    source = _source(
        _row(assignee_id="member-b", status="IN_REVIEW", updated_at="2026-12-11T19:30:00-05:00"),
        _row(status="DONE", completed_at="2026-12-09T08:00:00Z"),
        _row(assignee_id="", status="TODO", updated_at="2026-12-11T22:00:00Z"),
    )
    result = process_export(source, tmp_path / "report", **OPTIONS)
    report = json.loads((tmp_path / "report" / "report.json").read_text())
    assert result["completed_tasks"] == 0
    assert result["after_cutoff_rows"] == result["superseded_rows"] == 1
    assert report["assignees"][0]["assignee_id"] is None
    assert report["overdue_tasks"][0]["days_overdue"] == 2


def test_normalizes_bom_reordered_columns_and_timezone_equivalent_duplicates(tmp_path):
    fields = INPUT_FIELDS[::-1]
    source = _source(BASE_ROW[::-1], tuple(_row(updated_at="2026-12-10T13:30:00+05:30"))[::-1], header=fields)
    result = process_export(io.StringIO("\ufeff" + source.getvalue()), tmp_path / "report", **OPTIONS)
    assert result["task_count"] == result["duplicate_rows"] == 1


def test_tasks_due_today_are_open_and_unknown_completion_times_do_not_bias_cycle_time(tmp_path):
    result = process_export(
        _source(_row(due_date="2026-12-11"), _row(task_id="task-2", status="DONE")),
        tmp_path / "report", **OPTIONS,
    )
    assert result["open_tasks"] == result["completed_tasks"] == 1
    assert result["overdue_tasks"] == result["completed_with_cycle_time"] == result["completed_with_due_date"] == 0
    assert result["average_cycle_time_hours"] is None


@pytest.mark.parametrize(
    ("row", "message"),
    [
        (_row(status="MISSING"), "unknown task status"),
        (_row(task_id="=1+2"), "invalid task or assignee ID"),
        (_row(created_at="2026-12-08T08:00:00"), "timestamp with a timezone"),
        (_row(updated_at="2026-12-07T08:00:00Z"), "updated_at precedes"),
        (_row(due_date="2026-02-30"), "due_date must be"),
        (_row(completed_at="2026-12-09T08:00:00Z"), "completed_at must describe"),
        (_row(status="DONE", completed_at="2026-12-12T08:00:00Z"), "fall between"),
        (BASE_ROW[:-1], "wrong number"),
    ],
)
def test_invalid_record_fails_with_line_number_and_publishes_nothing(tmp_path, row, message):
    output = tmp_path / "report"
    with pytest.raises(ExportError, match=f"Line 3: .*{message}"):
        process_export(_source(BASE_ROW, row), output, **OPTIONS)
    assert list(tmp_path.iterdir()) == []


def test_skip_invalid_recovers_after_bad_quoting_oversized_lines_and_conflicts(tmp_path):
    valid = _source(BASE_ROW).getvalue()
    long_line = "x" * (MAX_LINE_CHARS * 2)
    source = io.StringIO(valid + '"unclosed\n' + long_line + "\n" + _source(
        _row(status="TODO"), _row(task_id="task-2"),
    ).getvalue().split("\n", 1)[1])
    result = process_export(source, tmp_path / "report", **OPTIONS, skip_invalid=True)
    assert result["task_count"] == 2
    assert result["rejected_rows"] == 3
    with (tmp_path / "report" / "rejected.csv").open(newline="") as rejected:
        assert list(csv.DictReader(rejected)) == [
            {"line": "3", "reason": "invalid CSV quoting"},
            {"line": "4", "reason": "record exceeds the line size limit"},
            {"line": "5", "reason": "conflicting snapshots for the same task and update timestamp"},
        ]


def test_wrong_tenant_fails_even_in_skip_mode(tmp_path):
    source = _source(BASE_ROW, _row(organization_id="org-private"))
    with pytest.raises(ExportError, match="^Line 3: record organization does not match"):
        process_export(source, tmp_path / "report", **OPTIONS, skip_invalid=True)
    assert list(tmp_path.iterdir()) == []


def test_conflicting_timestamps_fail_in_strict_mode(tmp_path):
    source = _source(BASE_ROW, _row(status="BLOCKED"))
    with pytest.raises(ExportError, match="^Line 3: conflicting snapshots"):
        process_export(source, tmp_path / "report", **OPTIONS)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("header", [INPUT_FIELDS[:-1], ("task_id", *INPUT_FIELDS[1:]), ()])
def test_invalid_schema_never_publishes_reports(tmp_path, header):
    with pytest.raises(ExportError, match="CSV header"):
        process_export(_source(header=header), tmp_path / "report", **OPTIONS, skip_invalid=True)
    assert list(tmp_path.iterdir()) == []


def test_existing_report_directory_is_preserved(tmp_path):
    destination = tmp_path / "report"
    destination.mkdir()
    existing = destination / "report.json"
    existing.write_text("previous result")
    with pytest.raises(FileExistsError):
        process_export(_source(BASE_ROW), destination, **OPTIONS)
    assert existing.read_text() == "previous result"


def test_incomplete_output_is_removed_if_report_writing_fails(tmp_path, monkeypatch):
    def fail(_db, destination, *_args):
        (destination / "report.json").write_text("partial")
        raise OSError("simulated write failure")

    monkeypatch.setattr(processing, "_write_reports", fail)
    with pytest.raises(OSError, match="simulated write failure"):
        process_export(_source(BASE_ROW), tmp_path / "report", **OPTIONS)
    assert list(tmp_path.iterdir()) == []


def test_cli_reports_encoding_failure_without_publishing_or_exposing_input(tmp_path, capsys):
    csv_path = tmp_path / "invalid.csv"
    csv_path.write_bytes(b"private-input-\xff")
    output = tmp_path / "report"
    result = main([str(csv_path), "--output", str(output), "--organization-id", "org-demo"])
    assert result == 1
    assert capsys.readouterr().err == "Export failed: input must be valid UTF-8.\n"
    assert not output.exists()

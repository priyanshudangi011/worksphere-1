"""Require the service-backed API suites to execute in hosted CI."""

import sys
from pathlib import Path
from xml.etree import ElementTree


def verify_report(path: Path) -> None:
    required = {
        "domain-queue.integration.test.ts",
        "auth.lifecycle.integration.test.ts",
        "task.concurrency.integration.test.ts",
    }
    suites = list(ElementTree.parse(path).getroot().iter("testsuite"))
    for filename in sorted(required):
        matches = [suite for suite in suites if suite.get("name", "").endswith(filename)]
        if len(matches) != 1 or not list(matches[0].findall("testcase")):
            raise SystemExit(f"Required integration suite missing or empty: {filename}")
    if any(suite.get("skipped", "0") != "0" for suite in suites) or any(
        case.find("skipped") is not None for suite in suites for case in suite.findall("testcase")
    ):
        raise SystemExit("API JUnit contains skipped tests. The CI suite must run all API cases.")
    print("All required service-backed API suites executed with no skipped API tests.")


if __name__ == "__main__":
    verify_report(Path(sys.argv[1]))

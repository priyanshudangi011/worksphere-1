import pytest


@pytest.fixture
def service_headers(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    credential = "x" * 32
    monkeypatch.setenv("ANALYTICS_SERVICE_SECRET", credential)
    return {"Authorization": f"Bearer {credential}"}

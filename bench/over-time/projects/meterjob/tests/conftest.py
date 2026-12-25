from pathlib import Path

import pytest

SAMPLES = Path(__file__).parent.parent / "samples"


@pytest.fixture
def april() -> Path:
    return SAMPLES / "april.csv"


@pytest.fixture
def make(tmp_path: Path):
    """Writes an input file from rows like "M1,2026-04-01T00:00,0.5"."""

    def write(*rows: str, name: str = "in.csv") -> Path:
        path = tmp_path / name
        path.write_text("\n".join(["meter,taken_at,kwh", *rows, ""]), encoding="utf-8")
        return path

    return write

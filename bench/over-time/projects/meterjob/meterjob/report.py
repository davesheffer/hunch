"""Writing the files finance picks up."""

import csv
import os
from collections.abc import Iterable, Sequence
from decimal import Decimal
from pathlib import Path

from meterjob.errors import InputError


def kwh(value: Decimal) -> str:
    return f"{value:.3f}"


def file_name(kind: str, month: str) -> str:
    return f"{kind}-{month}.csv"


def write(folder: Path, name: str, header: Sequence[str], rows: Iterable[Sequence[object]]) -> Path:
    """Writes next to the file first, so that finance never picks up half a report."""
    try:
        folder.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        raise InputError(f"can't write to {folder}: {error.strerror}") from error
    path = folder / name
    part = folder / f".{name}.part"
    with open(part, "w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)
    os.replace(part, path)
    return path

"""Reading and writing files in our own format."""

import csv
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from meterjob.errors import InputError

COLUMNS = ["meter", "taken_at", "kwh"]
TIME = "%Y-%m-%dT%H:%M"


@dataclass(frozen=True)
class Reading:
    meter: str
    taken_at: datetime
    kwh: Decimal


def parse(row: dict[str, str], line: int) -> Reading:
    try:
        return Reading(row["meter"], datetime.strptime(row["taken_at"], TIME), Decimal(row["kwh"]))
    except (ValueError, InvalidOperation, TypeError) as error:
        raise InputError(f"line {line} is not a reading: {error}; run clean first") from error


def load(path: Path) -> list[Reading]:
    """All readings of a clean file."""
    with open_rows(path) as file:
        return [parse(row, line) for line, row in enumerate(csv.DictReader(file), start=2)]


def open_rows(path: Path):
    """An input file, after a look at its header."""
    try:
        file = open(path, newline="", encoding="utf-8")
    except OSError as error:
        raise InputError(f"can't read {path}: {error.strerror}") from error
    header = file.readline().strip().split(",")
    if header != COLUMNS:
        file.close()
        raise InputError(f"{path} has the columns {','.join(header)}, not {','.join(COLUMNS)}")
    file.seek(0)
    return file


def save(path: Path, readings: Iterable[Reading]) -> None:
    with open(path, "w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(COLUMNS)
        for r in readings:
            writer.writerow([r.meter, r.taken_at.strftime(TIME), r.kwh])

"""Which rows make sense."""

import csv
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from meterjob.source import TIME, Reading, open_rows

#: More than this in an hour is a broken meter, not a customer.
MOST_KWH = Decimal(80)


@dataclass
class Cleaned:
    readings: list[Reading] = field(default_factory=list)
    left_out: Counter[str] = field(default_factory=Counter)


def problem(row: dict[str, str]) -> str | None:
    """Why a row can't be used, or None when it is fine."""
    if not row.get("meter"):
        return "no meter"
    try:
        datetime.strptime(row.get("taken_at") or "", TIME)
    except ValueError:
        return "no time"
    try:
        kwh = Decimal(row.get("kwh") or "")
    except InvalidOperation:
        return "no kwh"
    if kwh < 0:
        return "negative"
    if kwh > MOST_KWH:
        return "too high"
    return None


def clean(path: Path) -> Cleaned:
    result = Cleaned()
    with open_rows(path) as file:
        for row in csv.DictReader(file):
            reason = problem(row)
            if reason:
                result.left_out[reason] += 1
            else:
                result.readings.append(Reading(row["meter"], datetime.strptime(row["taken_at"], TIME), Decimal(row["kwh"])))
    return result

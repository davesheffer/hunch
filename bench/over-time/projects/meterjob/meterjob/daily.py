"""kWh per meter and day."""

from collections import defaultdict
from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from meterjob.source import Reading

Totals = dict[tuple[str, date], Decimal]


def per_day(readings: Iterable[Reading]) -> Totals:
    totals: Totals = defaultdict(Decimal)
    for r in readings:
        totals[r.meter, r.taken_at.date()] += r.kwh
    return dict(totals)


def by_month(totals: Totals) -> dict[str, Totals]:
    """The same totals, split by month: 2026-04 and so on."""
    months: dict[str, Totals] = defaultdict(dict)
    for (meter, day), kwh in totals.items():
        months[day.strftime("%Y-%m")][meter, day] = kwh
    return dict(months)

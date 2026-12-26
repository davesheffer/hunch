from datetime import date
from decimal import Decimal

from meterjob.cli import main
from meterjob.daily import by_month, per_day
from meterjob.source import load


def test_adds_up_per_day(make):
    totals = per_day(load(make("M1,2026-04-01T00:00,0.5", "M1,2026-04-01T23:00,0.25", "M1,2026-04-02T00:00,1")))
    assert totals == {("M1", date(2026, 4, 1)): Decimal("0.75"), ("M1", date(2026, 4, 2)): Decimal(1)}


def test_splits_by_month(make):
    totals = per_day(load(make("M1,2026-04-30T23:00,1", "M1,2026-05-01T00:00,2")))
    assert sorted(by_month(totals)) == ["2026-04", "2026-05"]


def test_command_exits_with_2_on_a_bad_file(make, tmp_path, capsys):
    assert main(["daily", str(make("M1,yesterday,1")), "--out", str(tmp_path)]) == 2
    assert "line 2" in capsys.readouterr().err
    assert main(["meters", str(tmp_path / "nothing.csv")]) == 2


def test_command_lists_meters(make, capsys):
    main(["meters", str(make("M2,2026-04-01T00:00,1", "M1,2026-04-01T00:00,1", "M2,2026-04-01T01:00,1"))])
    assert capsys.readouterr().out == "M1\nM2\n"

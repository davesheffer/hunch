from decimal import Decimal

from meterjob.clean import clean
from meterjob.cli import main


def test_leaves_out_what_makes_no_sense(april):
    result = clean(april)
    assert len(result.readings) == 6
    assert dict(result.left_out) == {"no kwh": 1, "negative": 1}


def test_too_high_is_a_broken_meter(make):
    result = clean(make("M1,2026-04-01T00:00,80", "M1,2026-04-01T01:00,80.001"))
    assert [r.kwh for r in result.readings] == [Decimal(80)]


def test_command_says_what_it_left_out(april, tmp_path, capsys):
    out = tmp_path / "clean.csv"
    assert main(["clean", str(april), str(out)]) == 0
    assert capsys.readouterr().out.splitlines() == ["kept 6", "left out 1: negative", "left out 1: no kwh"]
    assert out.read_text().splitlines()[1] == "M1,2026-04-01T00:00,0.412"

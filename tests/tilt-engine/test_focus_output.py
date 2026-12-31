"""What `flisk up` prints about the services it starts is plain: no internal phase names or banners."""

from pathlib import Path

PROFILES = Path(__file__).resolve().parents[2] / "runtime/engine/topologies/tilt/config/profiles.star"


def printed_lines() -> list[str]:
    return [line.strip() for line in PROFILES.read_text().splitlines() if line.strip().startswith("print(")]


def test_no_internal_wording_is_printed():
    for line in printed_lines():
        assert "UBER" not in line.upper()
        assert "FOCUS MODE" not in line.upper()
        assert "PRE-ALPHA" not in line.upper()

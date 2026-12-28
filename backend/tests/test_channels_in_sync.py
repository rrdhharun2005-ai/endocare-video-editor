"""Fails if the Python and TypeScript channel definitions drift apart.

The two processes write to and read from the same directories, so a mismatch
would mean media written under a name the other side never looks in.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.channels import ALL_CHANNELS

TS_SOURCE = Path(__file__).resolve().parents[2] / "src/common/endocare/channels.ts"


def test_typescript_channel_values_match_python():
    assert TS_SOURCE.is_file(), f"missing {TS_SOURCE}"

    text = TS_SOURCE.read_text(encoding="utf-8")
    ts_values = re.findall(r"^\s*(?:[A-Z0-9_]+):\s*'([a-z0-9-]+)'", text, re.MULTILINE)

    assert ts_values == [c.value for c in ALL_CHANNELS]

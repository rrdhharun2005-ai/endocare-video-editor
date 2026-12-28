"""The fixed set of recording channels for a procedure.

Kept in sync by hand with `src/common/endocare/channels.ts`. There is a test
(`tests/test_channels_in_sync.py`) that fails if the two drift apart.
"""

from __future__ import annotations

from enum import Enum


class Channel(str, Enum):
    """A recording channel. The value is also the on-disk directory name.

    Directory names are lowercase and hyphenated so they are stable across
    Windows (case-insensitive) and Linux (case-sensitive) storage.
    """

    UGI = "ugi"
    COLONOSCOPY = "colonoscopy"
    BIOPSY = "biopsy"
    #: Fourth channel, purpose not yet decided. Renaming this value later is a
    #: storage migration, not just a code change -- see docs/storage.md.
    CHANNEL_4 = "channel-4"

    @property
    def label(self) -> str:
        """Human-facing name, for the UI and for reports."""
        return _LABELS[self]


_LABELS: dict[Channel, str] = {
    Channel.UGI: "UGI",
    Channel.COLONOSCOPY: "Colonoscopy",
    Channel.BIOPSY: "Biopsy",
    Channel.CHANNEL_4: "Channel 4",
}

#: Every procedure gets a directory for every channel, whether or not it is
#: used. A missing directory and an unused channel are then the same thing,
#: which keeps the report generator from having to tell them apart.
ALL_CHANNELS: tuple[Channel, ...] = tuple(Channel)

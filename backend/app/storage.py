"""On-disk layout for procedure media, and safe creation of it.

Layout
------
    <media_root>/
        <patient_dir>/                 MRN-keyed, e.g. "mrn-000123__doe-john"
            <procedure_dir>/           e.g. "2026-12-28T103000Z__a1b2c3d4"
                ugi/
                colonoscopy/
                biopsy/
                channel-4/

Why patient/procedure/channel and not patient/channel/procedure: a report is
written per procedure, so everything one report cites lives under one
directory and can be archived or handed over as a unit.

Everything that decides a path is in this module. If the layout has to change,
`patient_dir_name`, `procedure_dir_name` and `procedure_root` are the only
functions to touch.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path, PurePath

from .channels import ALL_CHANNELS, Channel

#: Windows forbids these as a filename stem, with or without an extension, in
#: any letter case. Hitting one would make the directory uncreatable.
_WINDOWS_RESERVED = frozenset(
    ["con", "prn", "aux", "nul"]
    + [f"com{i}" for i in range(1, 10)]
    + [f"lpt{i}" for i in range(1, 10)]
)

#: Anything outside this set is replaced. Deliberately narrow: ASCII letters,
#: digits and the hyphen. No dots (hides extensions), no spaces (quoting bugs
#: in ffmpeg invocations), no underscore (reserved as our field separator).
_UNSAFE = re.compile(r"[^a-z0-9-]+")

#: Keep each path component well inside the 255-byte limit most filesystems
#: impose, leaving room for the separator and the other field.
_MAX_COMPONENT = 64


class UnsafePathError(ValueError):
    """Raised when a caller-supplied value cannot be made into a safe name."""


def slugify(value: str, *, max_length: int = _MAX_COMPONENT) -> str:
    """Reduce arbitrary text to a safe, lowercase path fragment.

    Returns an empty string when nothing usable survives; callers decide
    whether that is acceptable. Never returns a value containing a path
    separator, a leading or trailing hyphen, or a Windows reserved name.
    """
    # Decompose accents to ASCII rather than dropping the letter entirely, so
    # "Muñoz" becomes "munoz" and not "muoz".
    decomposed = unicodedata.normalize("NFKD", value)
    ascii_only = decomposed.encode("ascii", "ignore").decode("ascii")

    slug = _UNSAFE.sub("-", ascii_only.lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)

    if len(slug) > max_length:
        slug = slug[:max_length].rstrip("-")

    if slug.lower() in _WINDOWS_RESERVED:
        # Suffix rather than reject: "nul" is a plausible truncation of a real
        # name, and failing a procedure start over it would be worse.
        slug = f"{slug}-x"

    return slug


def patient_dir_name(mrn: str, display_name: str | None = None) -> str:
    """Directory name for a patient.

    The MRN carries identity; the name is a human hint for anyone browsing the
    storage by hand and is never parsed back out. A patient whose name is
    corrected later keeps the same directory, because the MRN is unchanged --
    so no media is orphaned by a spelling fix.
    """
    mrn_slug = slugify(mrn)
    if not mrn_slug:
        raise UnsafePathError(
            f"MRN {mrn!r} contains no characters usable in a directory name"
        )

    # Many HIS systems already prefix the MRN, which would otherwise produce a
    # directory called "mrn-mrn-000123". These folders get browsed by hand.
    # The prefix is stripped whether or not a separator follows it, because
    # "MRN-000123" and "MRN000123" are both spellings a HIS sends, and the
    # slug alphabet has already dropped any other separator.
    stem_slug = re.sub(r"^mrn-?", "", mrn_slug)
    if not stem_slug:
        raise UnsafePathError(
            f"MRN {mrn!r} is only the prefix, with no identifier after it"
        )
    stem = f"mrn-{stem_slug}"

    name_slug = slugify(display_name or "", max_length=40)
    return f"{stem}__{name_slug}" if name_slug else stem


def procedure_dir_name(started_at: datetime, procedure_id: str) -> str:
    """Directory name for one procedure.

    Timestamp first so a plain alphabetical listing is chronological, which is
    what someone looking for "this morning's cases" actually wants. The id
    suffix keeps two procedures that start in the same second apart -- which
    is not hypothetical when two rooms share a storage root.
    """
    if started_at.tzinfo is None:
        raise UnsafePathError(
            "started_at must be timezone-aware; a naive timestamp would make "
            "directory order depend on the machine's timezone"
        )

    stamp = started_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")

    id_slug = slugify(procedure_id)[:12]
    if not id_slug:
        raise UnsafePathError(
            f"procedure_id {procedure_id!r} contains no usable characters"
        )

    return f"{stamp}__{id_slug}"


def procedure_root(
    media_root: Path,
    *,
    mrn: str,
    started_at: datetime,
    procedure_id: str,
    display_name: str | None = None,
) -> Path:
    """Absolute path to one procedure's directory. Creates nothing."""
    path = (
        media_root
        / patient_dir_name(mrn, display_name)
        / procedure_dir_name(started_at, procedure_id)
    )
    _assert_within(media_root, path)
    return path


def channel_dir(procedure_root_path: Path, channel: Channel) -> Path:
    """Absolute path to one channel's directory inside a procedure."""
    return procedure_root_path / channel.value


def create_procedure_dirs(
    media_root: Path,
    *,
    mrn: str,
    started_at: datetime,
    procedure_id: str,
    display_name: str | None = None,
) -> dict[Channel, Path]:
    """Create the procedure directory and all four channel directories.

    Idempotent: safe to call again on an existing procedure, and safe to call
    concurrently from two processes. Returns the channel directories, so the
    caller does not have to rebuild the paths itself.

    This runs at procedure start, before any frame is recorded, so that a
    recorder process never has to create a directory mid-write.
    """
    root = procedure_root(
        media_root,
        mrn=mrn,
        started_at=started_at,
        procedure_id=procedure_id,
        display_name=display_name,
    )

    # exist_ok covers both the retry case and the two-at-once race: whichever
    # process loses the race finds the directory already there.
    root.mkdir(parents=True, exist_ok=True)

    dirs: dict[Channel, Path] = {}
    for channel in ALL_CHANNELS:
        path = channel_dir(root, channel)
        path.mkdir(exist_ok=True)
        dirs[channel] = path

    return dirs


def _assert_within(root: Path, candidate: Path) -> None:
    """Guard against a crafted MRN or id escaping the media root.

    `slugify` already strips separators and dots, so this should be
    unreachable. It is kept as a second check because the cost of being wrong
    is writing patient media outside the managed storage tree.
    """
    if not PurePath(candidate).is_relative_to(PurePath(root)):
        raise UnsafePathError(f"{candidate} escapes media root {root}")

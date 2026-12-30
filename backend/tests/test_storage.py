"""Tests for the on-disk layout.

These cover the inputs that actually arrive from a hospital system: MRNs with
punctuation, names with accents, two procedures in the same second, a retried
procedure start, and two rooms writing at once.
"""

from __future__ import annotations

import concurrent.futures
from datetime import datetime, timedelta, timezone

import pytest

from app.channels import ALL_CHANNELS, Channel
from app.storage import (
    UnsafePathError,
    create_procedure_dirs,
    patient_dir_name,
    procedure_dir_name,
    procedure_root,
    slugify,
)

AT = datetime(2026, 12, 28, 10, 30, 0, tzinfo=timezone.utc)


class TestSlugify:
    def test_lowercases_and_hyphenates(self):
        assert slugify("Doe John") == "doe-john"

    def test_folds_accents_to_ascii_letters(self):
        # Dropping the letter outright would turn Munoz into "muoz".
        assert slugify("Muñoz") == "munoz"

    def test_collapses_runs_of_separators(self):
        assert slugify("a   ///  b") == "a-b"

    def test_strips_leading_and_trailing_hyphens(self):
        assert slugify("  -hello-  ") == "hello"

    def test_removes_path_separators(self):
        assert "/" not in slugify("../../etc/passwd")
        assert "\\" not in slugify(r"..\..\windows")

    def test_removes_dots(self):
        # A dot would let a crafted value fake a file extension.
        assert slugify("report.exe") == "report-exe"

    def test_suffixes_windows_reserved_names(self):
        # "nul" as a directory name is uncreatable on Windows.
        assert slugify("NUL") == "nul-x"
        assert slugify("com1") == "com1-x"

    def test_truncates_without_leaving_a_trailing_hyphen(self):
        result = slugify("a" * 40 + "-" + "b" * 40, max_length=41)
        assert len(result) <= 41
        assert not result.endswith("-")

    def test_returns_empty_when_nothing_survives(self):
        assert slugify("///") == ""
        assert slugify("日本語") == ""


class TestPatientDirName:
    def test_includes_mrn_and_name(self):
        assert patient_dir_name("000123", "Doe, John") == "mrn-000123__doe-john"

    def test_name_is_optional(self):
        assert patient_dir_name("000123") == "mrn-000123"

    def test_blank_name_does_not_leave_a_dangling_separator(self):
        assert patient_dir_name("000123", "///") == "mrn-000123"

    def test_does_not_repeat_a_prefix_the_his_already_sent(self):
        # Seen from a real launch URL: patientId "MRN987654" produced
        # "mrn-mrn987654", which looks like a bug to anyone browsing storage.
        assert patient_dir_name("MRN987654") == "mrn-987654"
        assert patient_dir_name("MRN-000123") == "mrn-000123"
        assert patient_dir_name("mrn000123") == "mrn-000123"

    def test_an_mrn_that_is_only_the_prefix_is_refused(self):
        # Rather than silently creating a directory called "mrn-".
        with pytest.raises(UnsafePathError):
            patient_dir_name("MRN")
        with pytest.raises(UnsafePathError):
            patient_dir_name("mrn-")

    def test_an_mrn_that_merely_starts_with_those_letters_is_kept(self):
        # "mrnx" is not a prefix, it is an identifier.
        assert patient_dir_name("mrnx1") == "mrn-x1"

    def test_same_patient_keeps_one_dir_when_the_name_is_corrected(self):
        # A spelling fix must not orphan the media already recorded.
        before = patient_dir_name("000123", "Jhon Doe")
        after = patient_dir_name("000123", "John Doe")
        assert before.split("__")[0] == after.split("__")[0]

    def test_does_not_repeat_an_mrn_prefix_the_source_already_has(self):
        # HIS often supplies "MRN-000123"; "mrn-mrn-000123" reads badly to
        # anyone browsing the storage.
        assert patient_dir_name("MRN-000123") == "mrn-000123"
        assert patient_dir_name("MRN-000123", "Doe") == "mrn-000123__doe"

    def test_still_prefixes_a_bare_numeric_mrn(self):
        assert patient_dir_name("000123") == "mrn-000123"

    def test_rejects_an_mrn_with_no_usable_characters(self):
        with pytest.raises(UnsafePathError):
            patient_dir_name("///")


class TestProcedureDirName:
    def test_sorts_chronologically_as_plain_text(self):
        earlier = procedure_dir_name(AT, "aaaa")
        later = procedure_dir_name(AT + timedelta(hours=1), "0000")
        # Alphabetical order must match time order even when the id suffix
        # would sort the other way.
        assert earlier < later

    def test_distinguishes_two_procedures_in_the_same_second(self):
        # Two rooms sharing a storage root really do collide here.
        assert procedure_dir_name(AT, "room-a") != procedure_dir_name(AT, "room-b")

    def test_normalises_to_utc_so_order_is_timezone_independent(self):
        ist = timezone(timedelta(hours=5, minutes=30))
        same_instant = AT.astimezone(ist)
        assert procedure_dir_name(same_instant, "x") == procedure_dir_name(AT, "x")

    def test_rejects_a_naive_timestamp(self):
        with pytest.raises(UnsafePathError):
            procedure_dir_name(AT.replace(tzinfo=None), "x")

    def test_rejects_an_unusable_id(self):
        with pytest.raises(UnsafePathError):
            procedure_dir_name(AT, "///")


class TestCreateProcedureDirs:
    def test_creates_all_four_channels(self, tmp_path):
        dirs = create_procedure_dirs(
            tmp_path, mrn="000123", started_at=AT, procedure_id="abc123"
        )

        assert set(dirs) == set(ALL_CHANNELS)
        assert len(dirs) == 4
        for channel, path in dirs.items():
            assert path.is_dir(), f"{channel.value} was not created"

    def test_creates_unused_channels_too(self, tmp_path):
        # An unused channel and a missing one must look the same to the report
        # generator, so every channel dir exists from the start.
        dirs = create_procedure_dirs(
            tmp_path, mrn="000123", started_at=AT, procedure_id="abc123"
        )
        assert dirs[Channel.CHANNEL_4].is_dir()

    def test_is_idempotent_and_preserves_existing_media(self, tmp_path):
        kwargs = dict(mrn="000123", started_at=AT, procedure_id="abc123")

        first = create_procedure_dirs(tmp_path, **kwargs)
        recorded = first[Channel.UGI] / "clip.mp4"
        recorded.write_bytes(b"video")

        second = create_procedure_dirs(tmp_path, **kwargs)

        assert first == second
        assert recorded.read_bytes() == b"video", "a retry destroyed recorded media"

    def test_survives_two_processes_starting_at_once(self, tmp_path):
        # Two rooms, one storage root, same instant.
        kwargs = dict(mrn="000123", started_at=AT, procedure_id="abc123")

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            futures = [
                pool.submit(create_procedure_dirs, tmp_path, **kwargs)
                for _ in range(8)
            ]
            results = [f.result() for f in futures]

        assert all(r == results[0] for r in results)

    def test_three_patients_in_a_row_get_separate_trees(self, tmp_path):
        # The case described in the brief: back-to-back procedures.
        for i, mrn in enumerate(["000001", "000002", "000003"]):
            create_procedure_dirs(
                tmp_path,
                mrn=mrn,
                started_at=AT + timedelta(minutes=30 * i),
                procedure_id=f"proc-{i}",
            )

        patient_dirs = sorted(p.name for p in tmp_path.iterdir())
        assert patient_dirs == ["mrn-000001", "mrn-000002", "mrn-000003"]

    def test_one_patient_with_two_procedures_keeps_both(self, tmp_path):
        # Same patient returning: one patient dir, two procedure dirs.
        for i in range(2):
            create_procedure_dirs(
                tmp_path,
                mrn="000123",
                started_at=AT + timedelta(days=i),
                procedure_id=f"proc-{i}",
            )

        patient_dir = tmp_path / "mrn-000123"
        assert len(list(patient_dir.iterdir())) == 2

    def test_a_crafted_mrn_cannot_escape_the_media_root(self, tmp_path):
        root = tmp_path / "media"
        root.mkdir()

        create_procedure_dirs(
            root, mrn="../../escaped", started_at=AT, procedure_id="abc123"
        )

        assert not (tmp_path / "escaped").exists()
        assert list(root.iterdir()), "nothing was created inside the root"

    def test_procedure_root_creates_nothing(self, tmp_path):
        procedure_root(
            tmp_path, mrn="000123", started_at=AT, procedure_id="abc123"
        )
        assert list(tmp_path.iterdir()) == []

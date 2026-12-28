"""Tests for the procedure endpoints.

The scenarios mirror an endoscopy list: a procedure starts, the editor is
relaunched for the same patient, three patients run back to back, and two
rooms start at the same moment.
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.channels import ALL_CHANNELS

START = "/api/procedures"


def start(client: TestClient, **overrides: object) -> dict:
    body = {
        "his_order_id": "ORD-1",
        "patient_id": "MRN-1",
        "patient_name": "Doe, John",
        "procedure_type": "Upper GI Endoscopy",
    }
    body.update(overrides)
    response = client.post(START, json=body)
    assert response.status_code == 200, response.text
    return response.json()


class TestHealth:
    def test_reports_the_media_root(self, client: TestClient, media_root: Path):
        body = client.get("/api/health").json()

        assert body["status"] == "ok"
        assert body["media_root_writable"] is True
        assert Path(body["media_root"]) == media_root


class TestStartProcedure:
    def test_creates_the_procedure(self, client: TestClient):
        body = start(client)

        assert body["created"] is True
        assert body["his_order_id"] == "ORD-1"
        assert body["patient_id"] == "MRN-1"
        assert body["id"]

    def test_creates_all_four_channel_directories_on_disk(
        self, client: TestClient, media_root: Path
    ):
        body = start(client)

        assert len(body["channels"]) == 4
        for channel in body["channels"]:
            path = media_root / channel["relative_path"]
            assert path.is_dir(), f"{channel['channel']} missing at {path}"

    def test_channel_paths_are_relative_to_the_media_root(self, client: TestClient):
        body = start(client)

        for channel in body["channels"]:
            # The editor joins these with its own configured root, so an
            # absolute server path would be wrong and possibly unreachable.
            assert not Path(channel["relative_path"]).is_absolute()
            assert ".." not in channel["relative_path"]

    def test_reports_every_channel_with_its_label(self, client: TestClient):
        body = start(client)

        assert [c["channel"] for c in body["channels"]] == [
            c.value for c in ALL_CHANNELS
        ]
        assert [c["label"] for c in body["channels"]] == [
            c.label for c in ALL_CHANNELS
        ]

    def test_relaunching_returns_the_same_procedure(self, client: TestClient):
        # The editor is relaunched from the parent app mid-procedure.
        first = start(client)
        second = start(client)

        assert second["created"] is False
        assert second["id"] == first["id"]
        assert second["storage_path"] == first["storage_path"]

    def test_relaunching_does_not_disturb_recorded_media(
        self, client: TestClient, media_root: Path
    ):
        first = start(client)
        recorded = media_root / first["channels"][0]["relative_path"] / "clip.mp4"
        recorded.write_bytes(b"video")

        start(client)

        assert recorded.read_bytes() == b"video"

    def test_three_patients_back_to_back(self, client: TestClient, media_root: Path):
        ids = []
        for i in range(1, 4):
            body = start(client, his_order_id=f"ORD-{i}", patient_id=f"MRN-{i}")
            ids.append(body["id"])

        assert len(set(ids)) == 3
        assert len(list(media_root.iterdir())) == 3

    def test_same_patient_two_orders_share_one_patient_directory(
        self, client: TestClient, media_root: Path
    ):
        # A patient having both a UGI list slot and a later colonoscopy.
        start(client, his_order_id="ORD-A", patient_id="MRN-7")
        start(client, his_order_id="ORD-B", patient_id="MRN-7")

        patient_dirs = list(media_root.iterdir())
        assert len(patient_dirs) == 1
        assert len(list(patient_dirs[0].iterdir())) == 2

    def test_rejects_a_blank_order_id(self, client: TestClient):
        response = client.post(
            START, json={"his_order_id": "", "patient_id": "MRN-1"}
        )
        assert response.status_code == 422

    def test_rejects_a_missing_patient_id(self, client: TestClient):
        response = client.post(START, json={"his_order_id": "ORD-1"})
        assert response.status_code == 422

    def test_rejects_identifiers_that_yield_no_usable_directory_name(
        self, client: TestClient
    ):
        # Rather than write media somewhere unexpected.
        response = client.post(
            START, json={"his_order_id": "ORD-1", "patient_id": "///"}
        )
        assert response.status_code == 422
        assert "directory name" in response.json()["detail"]

    def test_a_crafted_patient_id_cannot_escape_the_media_root(
        self, client: TestClient, media_root: Path
    ):
        start(client, patient_id="../../escaped")

        assert not (media_root.parent / "escaped").exists()


class TestGetProcedureByOrder:
    def test_finds_a_started_procedure(self, client: TestClient):
        created = start(client)

        body = client.get(f"{START}/by-order", params={"his_order_id": "ORD-1"}).json()

        assert body["id"] == created["id"]
        assert body["created"] is False
        assert len(body["channels"]) == 4

    def test_404_for_an_unknown_order(self, client: TestClient):
        response = client.get(f"{START}/by-order", params={"his_order_id": "ORD-NOPE"})

        assert response.status_code == 404
        assert "ORD-NOPE" in response.json()["detail"]

    def test_handles_an_order_id_containing_a_slash(self, client: TestClient):
        # HIS order ids like ORD/2026/001 are realistic and must survive the
        # round trip through the URL path.
        start(client, his_order_id="ORD/2026/001")

        response = client.get(
            f"{START}/by-order", params={"his_order_id": "ORD/2026/001"}
        )

        assert response.status_code == 200
        assert response.json()["his_order_id"] == "ORD/2026/001"

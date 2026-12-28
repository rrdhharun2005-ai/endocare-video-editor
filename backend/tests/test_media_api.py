"""Tests for recordings, captures and detected cuts."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

AT = datetime(2026, 12, 28, 10, 30, tzinfo=timezone.utc)


@pytest.fixture
def procedure_id(client: TestClient) -> str:
    response = client.post(
        "/api/procedures",
        json={"his_order_id": "ORD-1", "patient_id": "MRN-1"},
    )
    assert response.status_code == 200, response.text
    return response.json()["id"]


def register_recording(client: TestClient, procedure_id: str, **overrides) -> dict:
    body = {
        "channel": "ugi",
        "file_name": "ugi-001.mp4",
        "started_at": AT.isoformat(),
    }
    body.update(overrides)
    response = client.post(
        f"/api/procedures/{procedure_id}/recordings", json=body
    )
    assert response.status_code == 200, response.text
    return response.json()


class TestRecordings:
    def test_registers_a_recording(self, client: TestClient, procedure_id: str):
        body = register_recording(client, procedure_id)

        assert body["channel"] == "ugi"
        assert body["file_name"] == "ugi-001.mp4"
        assert body["ended_at"] is None

    def test_rejects_an_unknown_channel(
        self, client: TestClient, procedure_id: str
    ):
        response = client.post(
            f"/api/procedures/{procedure_id}/recordings",
            json={
                "channel": "endoscope-5",
                "file_name": "x.mp4",
                "started_at": AT.isoformat(),
            },
        )
        assert response.status_code == 422

    def test_re_registering_the_same_file_updates_rather_than_duplicates(
        self, client: TestClient, procedure_id: str
    ):
        # A recorder reporting progress must not create a row per report.
        first = register_recording(client, procedure_id)
        second = register_recording(
            client,
            procedure_id,
            ended_at=(AT + timedelta(minutes=12)).isoformat(),
            duration_seconds=720.0,
        )

        assert second["id"] == first["id"]
        assert second["duration_seconds"] == 720.0
        assert second["ended_at"] is not None

        listed = client.get(f"/api/procedures/{procedure_id}/recordings").json()
        assert len(listed) == 1

    def test_the_same_file_name_on_another_channel_is_a_separate_recording(
        self, client: TestClient, procedure_id: str
    ):
        first = register_recording(client, procedure_id, channel="ugi")
        second = register_recording(client, procedure_id, channel="biopsy")

        assert second["id"] != first["id"]

    def test_a_channel_can_hold_several_recordings(
        self, client: TestClient, procedure_id: str
    ):
        # A feed stopped and restarted mid-procedure.
        register_recording(client, procedure_id, file_name="ugi-001.mp4")
        register_recording(
            client,
            procedure_id,
            file_name="ugi-002.mp4",
            started_at=(AT + timedelta(minutes=20)).isoformat(),
        )

        listed = client.get(f"/api/procedures/{procedure_id}/recordings").json()
        assert len(listed) == 2

    def test_404_for_an_unknown_procedure(self, client: TestClient):
        response = client.post(
            "/api/procedures/does-not-exist/recordings",
            json={
                "channel": "ugi",
                "file_name": "x.mp4",
                "started_at": AT.isoformat(),
            },
        )
        assert response.status_code == 404

    def test_rejects_a_naive_started_at(
        self, client: TestClient, procedure_id: str
    ):
        # Would make directory and listing order depend on the server's zone.
        response = client.post(
            f"/api/procedures/{procedure_id}/recordings",
            json={
                "channel": "ugi",
                "file_name": "x.mp4",
                "started_at": "2026-12-28T10:30:00",
            },
        )
        assert response.status_code == 422
        assert "timezone" in response.text.lower()


class TestCaptures:
    def test_registers_a_capture(self, client: TestClient, procedure_id: str):
        body = client.post(
            f"/api/procedures/{procedure_id}/captures",
            json={"channel": "ugi", "file_name": "frame-001.jpg",
                  "source_time_seconds": 42.5},
        ).json()

        assert body["channel"] == "ugi"
        assert body["source_time_seconds"] == 42.5
        # Taken is not the same as chosen for the report.
        assert body["include_in_report"] is False

    def test_captures_are_numbered_in_order(
        self, client: TestClient, procedure_id: str
    ):
        orders = []
        for i in range(3):
            body = client.post(
                f"/api/procedures/{procedure_id}/captures",
                json={"channel": "ugi", "file_name": f"frame-{i}.jpg"},
            ).json()
            orders.append(body["sort_order"])

        assert orders == [0, 1, 2]

    def test_a_double_press_does_not_fail_the_procedure(
        self, client: TestClient, procedure_id: str
    ):
        payload = {"channel": "ugi", "file_name": "frame-001.jpg"}
        first = client.post(
            f"/api/procedures/{procedure_id}/captures", json=payload
        ).json()
        second = client.post(
            f"/api/procedures/{procedure_id}/captures", json=payload
        ).json()

        assert second["id"] == first["id"]
        listed = client.get(f"/api/procedures/{procedure_id}/captures").json()
        assert len(listed) == 1

    def test_is_not_capped_at_six(self, client: TestClient, procedure_id: str):
        # The parent app caps report images at 6; captures during a procedure
        # are not the same thing and must not inherit that limit.
        for i in range(20):
            response = client.post(
                f"/api/procedures/{procedure_id}/captures",
                json={"channel": "ugi", "file_name": f"frame-{i:03d}.jpg"},
            )
            assert response.status_code == 200, response.text

        listed = client.get(f"/api/procedures/{procedure_id}/captures").json()
        assert len(listed) == 20

    def test_captures_span_all_four_channels(
        self, client: TestClient, procedure_id: str
    ):
        for channel in ["ugi", "colonoscopy", "biopsy", "channel-4"]:
            client.post(
                f"/api/procedures/{procedure_id}/captures",
                json={"channel": channel, "file_name": "frame-001.jpg"},
            )

        listed = client.get(f"/api/procedures/{procedure_id}/captures").json()
        assert {c["channel"] for c in listed} == {
            "ugi", "colonoscopy", "biopsy", "channel-4",
        }

    def test_updates_only_the_fields_sent(
        self, client: TestClient, procedure_id: str
    ):
        created = client.post(
            f"/api/procedures/{procedure_id}/captures",
            json={"channel": "ugi", "file_name": "f.jpg", "caption": "Antrum"},
        ).json()

        updated = client.patch(
            f"/api/captures/{created['id']}", json={"include_in_report": True}
        ).json()

        # The caption must survive a client that only toggles inclusion.
        assert updated["include_in_report"] is True
        assert updated["caption"] == "Antrum"

    def test_can_clear_a_caption_explicitly(
        self, client: TestClient, procedure_id: str
    ):
        created = client.post(
            f"/api/procedures/{procedure_id}/captures",
            json={"channel": "ugi", "file_name": "f.jpg", "caption": "typo"},
        ).json()

        updated = client.patch(
            f"/api/captures/{created['id']}", json={"caption": None}
        ).json()

        assert updated["caption"] is None

    def test_404_for_an_unknown_capture(self, client: TestClient):
        response = client.patch("/api/captures/nope", json={"caption": "x"})
        assert response.status_code == 404


class TestCuts:
    @pytest.fixture
    def recording_id(self, client: TestClient, procedure_id: str) -> str:
        return register_recording(client, procedure_id)["id"]

    def put_cuts(self, client: TestClient, recording_id: str, kind: str, segments):
        response = client.put(
            f"/api/recordings/{recording_id}/cuts",
            json={"kind": kind, "segments": segments},
        )
        assert response.status_code == 200, response.text
        return response.json()

    def test_stores_detected_black_segments(
        self, client: TestClient, recording_id: str
    ):
        body = self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
            {"start_seconds": 60.0, "end_seconds": 64.25},
        ])

        assert len(body) == 2
        assert all(c["kind"] == "black" for c in body)

    def test_returns_cuts_in_time_order(
        self, client: TestClient, recording_id: str
    ):
        body = self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 60.0, "end_seconds": 64.0},
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])

        assert [c["start_seconds"] for c in body] == [3.5, 60.0]

    def test_re_running_detection_replaces_its_own_findings(
        self, client: TestClient, recording_id: str
    ):
        self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])
        body = self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 10.0, "end_seconds": 12.0},
        ])

        assert [c["start_seconds"] for c in body] == [10.0]

    def test_re_running_detection_keeps_manual_cuts(
        self, client: TestClient, recording_id: str
    ):
        # The case that matters: a clinician marks a lesion by hand, then
        # black detection is re-run with a different threshold.
        self.put_cuts(client, recording_id, "manual", [
            {"start_seconds": 100.0, "end_seconds": 110.0, "label": "Polyp"},
        ])
        self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])
        body = self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 20.0, "end_seconds": 22.0},
        ])

        kinds = {c["kind"]: c for c in body}
        assert kinds["manual"]["label"] == "Polyp"
        assert kinds["black"]["start_seconds"] == 20.0

    def test_saving_manual_cuts_keeps_detection_results(
        self, client: TestClient, recording_id: str
    ):
        self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])
        body = self.put_cuts(client, recording_id, "manual", [
            {"start_seconds": 50.0, "end_seconds": 55.0},
        ])

        assert len(body) == 2

    def test_an_empty_run_clears_only_that_kind(
        self, client: TestClient, recording_id: str
    ):
        # Detection that finds nothing must clear the previous run's cuts.
        self.put_cuts(client, recording_id, "manual", [
            {"start_seconds": 100.0, "end_seconds": 110.0},
        ])
        self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])

        body = self.put_cuts(client, recording_id, "black", [])

        assert len(body) == 1
        assert body[0]["kind"] == "manual"

    def test_rejects_a_zero_length_segment(
        self, client: TestClient, recording_id: str
    ):
        response = client.put(
            f"/api/recordings/{recording_id}/cuts",
            json={"kind": "black",
                  "segments": [{"start_seconds": 5.0, "end_seconds": 5.0}]},
        )
        assert response.status_code == 422

    def test_rejects_a_reversed_segment(
        self, client: TestClient, recording_id: str
    ):
        response = client.put(
            f"/api/recordings/{recording_id}/cuts",
            json={"kind": "black",
                  "segments": [{"start_seconds": 9.0, "end_seconds": 4.0}]},
        )
        assert response.status_code == 422

    def test_a_rejected_run_does_not_delete_the_previous_one(
        self, client: TestClient, recording_id: str
    ):
        # Validation happens before the delete, so a bad run is not a way to
        # lose good data.
        self.put_cuts(client, recording_id, "black", [
            {"start_seconds": 3.5, "end_seconds": 5.0},
        ])

        client.put(
            f"/api/recordings/{recording_id}/cuts",
            json={"kind": "black",
                  "segments": [{"start_seconds": 9.0, "end_seconds": 4.0}]},
        )

        remaining = client.get(f"/api/recordings/{recording_id}/cuts").json()
        assert [c["start_seconds"] for c in remaining] == [3.5]

    def test_rejects_an_unknown_kind(
        self, client: TestClient, recording_id: str
    ):
        response = client.put(
            f"/api/recordings/{recording_id}/cuts",
            json={"kind": "guesswork", "segments": []},
        )
        assert response.status_code == 422

    def test_404_for_an_unknown_recording(self, client: TestClient):
        response = client.put(
            "/api/recordings/nope/cuts", json={"kind": "black", "segments": []}
        )
        assert response.status_code == 404

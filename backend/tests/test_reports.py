"""Citizen requests and reports with GPS, timestamp and photos (task T4 / V2)."""

import uuid
from datetime import UTC, datetime, timedelta

from conftest import _PASSWORD_HASH, IN_A, IN_B, OUTSIDE, PASSWORD, count_audit, web_login
from sqlalchemy import text

from app.db import SessionLocal
from app.models import RoleAssignment, User

API = "/api/v1"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200  # enough of a JPEG for the type check
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200


def now_iso(delta: timedelta = timedelta()) -> str:
    return (datetime.now(UTC) + delta).isoformat()


def resident(client, phone="9811111111", location=IN_A) -> dict:
    body = {"displayName": f"Resident {phone[-2:]}", "phone": phone, "password": PASSWORD, "client": "mobile"}
    if location is not None:
        body["location"] = location
    res = client.post(f"{API}/auth/register", json=body)
    assert res.status_code == 201, res.text
    return {"Authorization": f"Bearer {res.json()['session']['token']}"}


def staff(ctx, client, email: str, role: str, ward: str | None) -> dict:
    """A staff account created directly, signed in like the mobile app (bearer token)."""
    with SessionLocal() as db:
        db.add(
            User(
                organization_id=uuid.UUID(ctx.org_id), display_name=email, email=email, password_hash=_PASSWORD_HASH, status="ACTIVE",
                role_assignments=[RoleAssignment(role=role, scope_kind="SERVICE_AREA" if ward else "ORGANIZATION", service_area_id=ward)],
            )
        )
        db.commit()
    res = client.post(f"{API}/auth/login", json={"identifier": email, "password": PASSWORD, "client": "mobile"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['session']['token']}"}


def upload(client, auth, data=JPEG, name="photo.jpg", content_type="image/jpeg"):
    return client.post(f"{API}/report-photos", headers=auth, files={"file": (name, data, content_type)})


def report_body(**overrides) -> dict:
    body = {
        "category": "MISSED_COLLECTION",
        "description": "Waste was not collected this morning.",
        "wasteAmount": "MEDIUM",
        "location": {**IN_B, "accuracyM": 8.5},
        "capturedAt": now_iso(),
    }
    return {**body, **overrides}


# ───────── Submitting ─────────


def test_resident_submits_a_report_with_gps_and_photo(client, ctx):
    auth = resident(client)
    photo = upload(client, auth)
    assert photo.status_code == 201, photo.text
    photo_id = photo.json()["photo"]["id"]
    assert photo.json()["photo"]["mimeType"] == "image/jpeg"

    res = client.post(f"{API}/reports", headers=auth, json=report_body(photoIds=[photo_id]))
    assert res.status_code == 201, res.text
    report = res.json()["report"]
    assert report["reference"].startswith("R-")
    assert report["status"] == "SUBMITTED"
    # The zone and ward come from where the photo was taken (Zone B1), not from the resident's home (A1).
    assert report["zone"]["code"] == "B1"
    assert report["serviceArea"]["id"] == ctx.ward_b
    assert report["location"] == {**IN_B, "accuracyM": 8.5, "source": "GPS"}
    assert [p["id"] for p in report["photos"]] == [photo_id]
    assert report["history"][0]["status"] == "SUBMITTED"
    assert "reporter" not in report  # the citizen's own view has no contact block
    assert count_audit("report.created") == 1

    # The photo can be downloaded by its owner.
    img = client.get(f"{API}/report-photos/{photo_id}", headers=auth)
    assert img.status_code == 200
    assert img.headers["content-type"] == "image/jpeg"
    assert img.content == JPEG


def test_home_location_is_the_fallback_when_gps_is_unavailable(client, ctx):
    auth = resident(client)
    res = client.post(f"{API}/reports", headers=auth, json=report_body(location=None, useHomeLocation=True, category="ADDITIONAL_COLLECTION"))
    assert res.status_code == 201, res.text
    report = res.json()["report"]
    assert report["location"]["source"] == "HOME"
    assert report["location"]["accuracyM"] is None
    assert report["zone"]["code"] == "A1"

    # A resident who registered by picking a ward (no location) has no home to fall back on.
    reg = client.post(f"{API}/auth/register", json={"displayName": "No Home", "phone": "9822222222", "password": PASSWORD, "client": "mobile", "serviceAreaId": ctx.ward_a})
    assert reg.status_code == 201, reg.text
    no_home = {"Authorization": f"Bearer {reg.json()['session']['token']}"}
    res = client.post(f"{API}/reports", headers=no_home, json=report_body(location=None, useHomeLocation=True))
    assert res.status_code == 422
    assert "no home location" in res.json()["error"]["details"][0]["message"]


def test_report_validation_messages(client, ctx):
    auth = resident(client)

    def error_fields(body):
        res = client.post(f"{API}/reports", headers=auth, json=body)
        assert res.status_code == 422, res.text
        return {d["field"]: d["message"] for d in res.json()["error"]["details"]}

    assert "location" in error_fields(report_body(location=None))
    assert "outside the area" in error_fields(report_body(location=OUTSIDE))["location"]
    assert "not both" in error_fields(report_body(useHomeLocation=True))["location"]
    assert "future" in error_fields(report_body(capturedAt=now_iso(timedelta(hours=1))))["capturedAt"]
    assert "7 days" in error_fields(report_body(capturedAt=now_iso(-timedelta(days=8))))["capturedAt"]
    assert "description" in error_fields(report_body(description="hi"))
    assert "category" in error_fields(report_body(category="PARTY"))
    assert "wasteAmount" in error_fields(report_body(wasteAmount="HUGE"))
    assert "photoIds" in error_fields(report_body(photoIds=[str(uuid.uuid4())]))
    assert "capturedAt" in error_fields(report_body(capturedAt="2026-12-14T10:00:00"))  # time zone required


def test_photos_are_checked_and_cannot_be_reused_or_stolen(client, ctx):
    auth = resident(client)
    other = resident(client, phone="9833333333")

    fake = upload(client, auth, data=b"<html>not an image</html>", name="photo.jpg", content_type="image/jpeg")
    assert fake.status_code == 415
    assert fake.json()["error"]["code"] == "UNSUPPORTED_PHOTO"

    big = upload(client, auth, data=JPEG + b"\x00" * (5 * 1024 * 1024))
    assert big.status_code == 413

    png = upload(client, auth, data=PNG, name="x.gif", content_type="image/gif")  # name and type claimed by the client are ignored
    assert png.status_code == 201
    assert png.json()["photo"]["mimeType"] == "image/png"
    photo_id = png.json()["photo"]["id"]

    # Another resident can neither see nor attach this photo.
    assert client.get(f"{API}/report-photos/{photo_id}", headers=other).status_code == 404
    stolen = client.post(f"{API}/reports", headers=other, json=report_body(photoIds=[photo_id]))
    assert stolen.status_code == 422

    assert client.post(f"{API}/reports", headers=auth, json=report_body(photoIds=[photo_id])).status_code == 201
    reused = client.post(f"{API}/reports", headers=auth, json=report_body(photoIds=[photo_id]))
    assert reused.status_code == 422  # already attached to the first report


def test_only_residents_submit(client, ctx):
    admin = web_login("admin@test.local")
    res = admin.post(f"{API}/reports", json=report_body())
    assert res.status_code == 403
    assert client.post(f"{API}/reports", json=report_body()).status_code == 401


def test_reports_per_hour_are_limited(client, ctx):
    auth = resident(client)
    for _ in range(10):
        assert client.post(f"{API}/reports", headers=auth, json=report_body()).status_code == 201
    res = client.post(f"{API}/reports", headers=auth, json=report_body())
    assert res.status_code == 429


# ───────── Seeing reports ─────────


def test_residents_see_only_their_reports_and_staff_see_their_wards(client, ctx):
    sita = resident(client)
    ram = resident(client, phone="9844444444")
    in_b = client.post(f"{API}/reports", headers=sita, json=report_body()).json()["report"]  # Ward B
    in_a = client.post(f"{API}/reports", headers=ram, json=report_body(location=IN_A, category="ILLEGAL_DUMPING")).json()["report"]  # Ward A

    mine = client.get(f"{API}/reports", headers=sita).json()["items"]
    assert [r["id"] for r in mine] == [in_b["id"]]
    assert client.get(f"{API}/reports/{in_a['id']}", headers=sita).status_code == 404

    admin = web_login("admin@test.local")
    everything = admin.get(f"{API}/reports").json()["items"]
    assert {r["id"] for r in everything} == {in_a["id"], in_b["id"]}
    assert everything[0]["reporter"]["phone"] in ("9811111111", "9844444444")
    assert [r["id"] for r in admin.get(f"{API}/reports", params={"serviceAreaId": ctx.ward_a}).json()["items"]] == [in_a["id"]]
    assert admin.get(f"{API}/reports", params={"status": "CLOSED"}).json()["items"] == []
    assert len(admin.get(f"{API}/reports", params={"open": "true"}).json()["items"]) == 2

    supervisor_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert [r["id"] for r in client.get(f"{API}/reports", headers=supervisor_b).json()["items"]] == [in_b["id"]]
    assert client.get(f"{API}/reports/{in_a['id']}", headers=supervisor_b).status_code == 404
    detail = client.get(f"{API}/reports/{in_b['id']}", headers=supervisor_b).json()["report"]
    assert detail["reporter"]["displayName"] == "Resident 11"
    assert "internalNote" in detail["history"][0]


def test_staff_in_the_ward_can_open_report_photos(client, ctx):
    sita = resident(client)
    photo_id = upload(client, sita).json()["photo"]["id"]
    client.post(f"{API}/reports", headers=sita, json=report_body(photoIds=[photo_id]))  # Ward B

    supervisor_a = staff(ctx, client, "sup-a@test.local", "SUPERVISOR", ctx.ward_a)
    supervisor_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/report-photos/{photo_id}", headers=supervisor_b).status_code == 200
    assert client.get(f"{API}/report-photos/{photo_id}", headers=supervisor_a).status_code == 404


def test_unattached_photos_expire(client, ctx):
    auth = resident(client)
    old = upload(client, auth).json()["photo"]["id"]
    with SessionLocal() as db:
        db.execute(text("UPDATE report_photos SET created_at = now() - interval '2 days' WHERE id = :id"), {"id": old})
        db.commit()
    upload(client, auth)  # each upload clears expired ones
    assert client.get(f"{API}/report-photos/{old}", headers=auth).status_code == 404

"""Zones, collection locations, and finding the citizen's zone from their location (task T1/T2)."""

from conftest import IN_A, IN_B, OUTSIDE, PASSWORD, ZONE_A, count_audit, square, web_login

API = "/api/v1"


def register(client, location=None, phone="9811111111", **extra):
    body = {"displayName": "Sita Resident", "phone": phone, "password": PASSWORD, "client": "mobile", **extra}
    if location is not None:
        body["location"] = location
    return client.post(f"{API}/auth/register", json=body)


# ───────── Finding the zone ─────────


def test_locate_finds_the_zone_and_ward_or_says_outside(client, ctx):
    res = client.get(f"{API}/zones/locate", params=IN_B)
    assert res.status_code == 200
    assert res.json()["zone"]["code"] == "B1"
    assert res.json()["serviceArea"]["id"] == ctx.ward_b

    # A point exactly on the shared edge still belongs to a zone.
    edge = client.get(f"{API}/zones/locate", params={"latitude": 27.674, "longitude": 85.338})
    assert edge.status_code == 200

    out = client.get(f"{API}/zones/locate", params=OUTSIDE)
    assert out.status_code == 404
    assert out.json()["error"]["code"] == "OUTSIDE_SERVICE_AREA"

    bad = client.get(f"{API}/zones/locate", params={"latitude": 95, "longitude": 85})
    assert bad.status_code == 422


# ───────── Registration from location (proposal §5.3.1 step 1) ─────────


def test_registering_with_a_location_puts_the_resident_in_that_zone(client, ctx):
    res = register(client, IN_B, address="Near the temple")
    assert res.status_code == 201, res.text
    user = res.json()["user"]
    assert user["serviceArea"]["id"] == ctx.ward_b

    me = client.get(f"{API}/me/location", headers={"Authorization": f"Bearer {res.json()['session']['token']}"})
    loc = me.json()["location"]
    assert loc["zone"]["code"] == "B1"
    assert loc["address"] == "Near the temple"
    assert abs(loc["latitude"] - IN_B["latitude"]) < 1e-9 and abs(loc["longitude"] - IN_B["longitude"]) < 1e-9


def test_registration_outside_every_zone_or_without_any_area_is_refused(client, ctx):
    out = register(client, OUTSIDE)
    assert out.status_code == 422
    assert out.json()["error"]["details"][0]["field"] == "location"

    nothing = register(client)
    assert nothing.status_code == 422
    assert nothing.json()["error"]["details"][0]["field"] == "serviceAreaId"

    # Picking a ward still works for people who don't share their location.
    assert register(client, serviceAreaId=ctx.ward_a).status_code == 201


def test_a_resident_moving_home_changes_zone_and_ward(client, ctx):
    token = register(client, IN_A).json()["session"]["token"]
    auth = {"Authorization": f"Bearer {token}"}

    moved = client.put(f"{API}/me/location", json=IN_B, headers=auth)
    assert moved.status_code == 200
    assert moved.json()["location"]["zone"]["code"] == "B1"
    me = client.get(f"{API}/me", headers=auth).json()["user"]
    assert me["serviceArea"]["id"] == ctx.ward_b
    assert count_audit("location.home_set") == 1

    assert client.put(f"{API}/me/location", json=OUTSIDE, headers=auth).status_code == 422


# ───────── Zone administration ─────────


def test_admin_lists_and_creates_zones_without_overlaps(ctx):
    admin = web_login("admin@test.local")
    listed = admin.get(f"{API}/zones").json()["items"]
    assert [z["code"] for z in listed] == ["A1", "B1"]
    assert listed[0]["boundary"]["type"] == "MultiPolygon"
    assert listed[0]["areaSqM"] > 600_000  # about 790 m × 890 m

    overlap = admin.post(f"{API}/zones", json={"code": "a2", "name": "Overlap", "serviceAreaId": ctx.ward_a, "boundary": square(85.336, 27.676, 85.340, 27.680)})
    assert overlap.status_code == 409
    assert overlap.json()["error"]["code"] == "ZONE_OVERLAP"

    # Touching zone A1 along its north edge is fine.
    north = square(ZONE_A[0], ZONE_A[3], ZONE_A[2], ZONE_A[3] + 0.004)
    created = admin.post(f"{API}/zones", json={"code": "a2", "name": "Zone A2", "serviceAreaId": ctx.ward_a, "boundary": north})
    assert created.status_code == 201, created.text
    assert created.json()["zone"]["code"] == "A2"
    assert count_audit("zone.created") == 1

    duplicate = admin.post(f"{API}/zones", json={"code": "A2", "name": "Again", "serviceAreaId": ctx.ward_a, "boundary": square(85.0, 27.0, 85.001, 27.001)})
    assert duplicate.status_code == 409


def test_invalid_boundaries_are_rejected_with_field_errors(ctx):
    admin = web_login("admin@test.local")
    open_ring = {"type": "Polygon", "coordinates": [[[85.0, 27.0], [85.1, 27.0], [85.1, 27.1], [85.0, 27.1]]]}
    res = admin.post(f"{API}/zones", json={"code": "X1", "name": "Bad", "serviceAreaId": ctx.ward_a, "boundary": open_ring})
    assert res.status_code == 422
    assert res.json()["error"]["details"][0]["field"].startswith("boundary")

    bow_tie = {"type": "Polygon", "coordinates": [[[85.0, 27.0], [85.1, 27.1], [85.1, 27.0], [85.0, 27.1], [85.0, 27.0]]]}
    res = admin.post(f"{API}/zones", json={"code": "X1", "name": "Bad", "serviceAreaId": ctx.ward_a, "boundary": bow_tie})
    assert res.status_code == 422
    assert res.json()["error"]["details"][0]["field"] == "boundary"


def test_redrawing_a_zone_moves_its_locations_and_checks_the_version(client, ctx):
    register(client, IN_A)
    admin = web_login("admin@test.local")
    zone_a = admin.get(f"{API}/zones").json()["items"][0]
    assert zone_a["locationCount"] == 1

    # Shrink zone A1 so the resident's home is no longer inside it.
    smaller = square(85.330, 27.670, 85.332, 27.672)
    res = admin.patch(f"{API}/zones/{ctx.zone_a}", json={"boundary": smaller, "expectedVersion": 1})
    assert res.status_code == 200, res.text
    assert res.json()["zone"]["version"] == 2
    assert res.json()["zone"]["locationCount"] == 0

    stale = admin.patch(f"{API}/zones/{ctx.zone_a}", json={"name": "Late edit", "expectedVersion": 1})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "VERSION_CONFLICT"

    # The location keeps its ward but has no zone until the map covers it again.
    locations = admin.get(f"{API}/collection-locations").json()["items"]
    assert locations[0]["zone"] is None
    assert locations[0]["serviceArea"]["id"] == ctx.ward_a


def test_only_staff_see_zones_and_only_admins_change_them(client, ctx):
    assert client.get(f"{API}/zones").status_code == 401
    token = register(client, IN_A).json()["session"]["token"]
    auth = {"Authorization": f"Bearer {token}"}
    assert client.get(f"{API}/zones", headers=auth).status_code == 403
    assert client.get(f"{API}/collection-locations", headers=auth).status_code == 403
    assert client.post(f"{API}/zones", headers=auth, json={"code": "Z", "name": "Zed", "serviceAreaId": ctx.ward_a, "boundary": square(85.0, 27.0, 85.1, 27.1)}).status_code == 403


def test_admin_adds_a_collection_point_and_the_zone_is_found(ctx):
    admin = web_login("admin@test.local")
    res = admin.post(f"{API}/collection-locations", json={"label": "Shared bin, chowk", **IN_B})
    assert res.status_code == 201, res.text
    assert res.json()["location"]["zone"]["code"] == "B1"
    assert res.json()["location"]["resident"] is None

    outside = admin.post(f"{API}/collection-locations", json={"label": "Far away", **OUTSIDE})
    assert outside.status_code == 422

    by_zone = admin.get(f"{API}/collection-locations", params={"zoneId": ctx.zone_b}).json()["items"]
    assert [loc["label"] for loc in by_zone] == ["Shared bin, chowk"]

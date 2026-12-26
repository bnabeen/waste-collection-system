from conftest import PASSWORD, web_login


def register_resident(client, ctx, phone="9800000011"):
    res = client.post(
        "/api/v1/auth/register",
        json={"displayName": "Resident", "phone": phone, "serviceAreaId": ctx.ward_a, "password": PASSWORD, "client": "mobile"},
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_admin_sees_new_residents_in_the_user_list(client, ctx):
    register_resident(client, ctx)
    admin = web_login("admin@test.local")
    res = admin.get("/api/v1/users")
    assert res.status_code == 200
    assert [[u["displayName"], u["primaryRole"]] for u in res.json()["items"]] == [["Resident", "RESIDENT"], ["Admin", "ADMIN"]]
    assert len(admin.get("/api/v1/users?role=RESIDENT&q=resi").json()["items"]) == 1


def test_user_list_pages_with_a_cursor(client, ctx):
    for i in range(3):
        register_resident(client, ctx, phone=f"980000001{i}")
    admin = web_login("admin@test.local")
    first = admin.get("/api/v1/users?limit=2").json()
    assert len(first["items"]) == 2 and first["nextCursor"]
    second = admin.get(f"/api/v1/users?limit=2&cursor={first['nextCursor']}").json()
    assert len(second["items"]) == 2 and second["nextCursor"] is None
    ids = [u["id"] for u in first["items"] + second["items"]]
    assert len(set(ids)) == 4


def test_residents_cannot_list_users(client, ctx):
    token = register_resident(client, ctx)["session"]["token"]
    res = client.get("/api/v1/users", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 403


def test_admin_creates_a_collector_who_signs_in_at_once_on_mobile(client, ctx):
    admin = web_login("admin@test.local")
    res = admin.post("/api/v1/users", json={"displayName": "Team 02", "phone": "9811111111", "email": "Team02@Test.local",
                                            "role": "COLLECTOR", "serviceAreaId": ctx.ward_a, "password": PASSWORD})
    assert res.status_code == 201, res.text
    assert res.json()["user"]["status"] == "ACTIVE" and res.json()["user"]["primaryRole"] == "COLLECTOR"
    for identifier in ("9811111111", "team02@test.local"):
        login = client.post("/api/v1/auth/login", json={"identifier": identifier, "password": PASSWORD, "client": "mobile"})
        assert login.status_code == 200, login.text
    # Same phone again is refused; a collector needs a ward; phone or email is required.
    again = admin.post("/api/v1/users", json={"displayName": "Copy", "phone": "9811111111", "role": "RESIDENT", "serviceAreaId": ctx.ward_a, "password": PASSWORD})
    assert again.status_code == 409 and again.json()["error"]["code"] == "ACCOUNT_EXISTS"
    no_ward = admin.post("/api/v1/users", json={"displayName": "No ward", "phone": "9822222222", "role": "COLLECTOR", "serviceAreaId": None, "password": PASSWORD})
    assert no_ward.status_code == 422
    no_contact = admin.post("/api/v1/users", json={"displayName": "Nobody", "role": "RESIDENT", "serviceAreaId": ctx.ward_a, "password": PASSWORD})
    assert no_contact.status_code == 422 and no_contact.json()["error"]["details"][0]["field"] == "phone"
    short = admin.post("/api/v1/users", json={"displayName": "Short", "phone": "9833333333", "role": "RESIDENT", "serviceAreaId": ctx.ward_a, "password": "abc"})
    assert short.status_code == 422 and short.json()["error"]["details"][0]["field"] == "password"


def test_only_admins_create_accounts(client, ctx):
    token = register_resident(client, ctx)["session"]["token"]
    res = client.post("/api/v1/users", headers={"Authorization": f"Bearer {token}"},
                      json={"displayName": "Someone", "phone": "9844444444", "role": "ADMIN", "serviceAreaId": None, "password": PASSWORD})
    assert res.status_code == 403, res.text


def test_admin_sets_a_new_password_and_the_old_one_stops_working(client, ctx):
    registered = register_resident(client, ctx)
    user, token = registered["user"], registered["session"]["token"]
    admin = web_login("admin@test.local")
    res = admin.post(f"/api/v1/users/{user['id']}/password", json={"password": "new-password-1", "expectedVersion": user["version"]})
    assert res.status_code == 200, res.text
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401  # signed out everywhere
    assert client.post("/api/v1/auth/login", json={"identifier": "9800000011", "password": PASSWORD}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"identifier": "9800000011", "password": "new-password-1"}).status_code == 200
    stale = admin.post(f"/api/v1/users/{user['id']}/password", json={"password": "new-password-2", "expectedVersion": user["version"]})
    assert stale.status_code == 409
    own = admin.post(f"/api/v1/users/{ctx.admin_id}/password", json={"password": "new-password-3", "expectedVersion": 1})
    assert own.status_code == 403


def test_suspending_revokes_sessions_and_reactivating_restores_sign_in(client, ctx):
    registered = register_resident(client, ctx)
    user, token = registered["user"], registered["session"]["token"]
    admin = web_login("admin@test.local")

    suspended = admin.post(f"/api/v1/users/{user['id']}/suspend", json={"expectedVersion": user["version"]})
    assert suspended.status_code == 200
    assert suspended.json()["user"]["status"] == "SUSPENDED"
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"identifier": "9800000011", "password": PASSWORD}).status_code == 401

    stale = admin.post(f"/api/v1/users/{user['id']}/reactivate", json={"expectedVersion": user["version"]})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "VERSION_CONFLICT"
    ok = admin.post(f"/api/v1/users/{user['id']}/reactivate", json={"expectedVersion": suspended.json()["user"]["version"]})
    assert ok.json()["user"]["status"] == "ACTIVE"


def test_changes_role_and_ward_and_protects_the_admin(client, ctx):
    user = register_resident(client, ctx)["user"]
    admin = web_login("admin@test.local")
    res = admin.patch(
        f"/api/v1/users/{user['id']}/access", json={"role": "COLLECTOR", "serviceAreaId": ctx.ward_b, "expectedVersion": user["version"]}
    )
    assert res.status_code == 200, res.text
    assert res.json()["user"]["primaryRole"] == "COLLECTOR"
    assert res.json()["user"]["serviceArea"]["name"] == "Ward B"

    needs_area = admin.patch(
        f"/api/v1/users/{user['id']}/access",
        json={"role": "COLLECTOR", "serviceAreaId": None, "expectedVersion": res.json()["user"]["version"]},
    )
    assert needs_area.status_code == 422

    self_suspend = admin.post(f"/api/v1/users/{ctx.admin_id}/suspend", json={"expectedVersion": 1})
    assert self_suspend.status_code == 403


def test_an_admin_can_demote_another_admin_who_is_signed_out(client, ctx):
    admin = web_login("admin@test.local")
    created = admin.post("/api/v1/users", json={"displayName": "Admin 2", "email": "admin2@test.local", "role": "ADMIN",
                                                "serviceAreaId": None, "password": PASSWORD})
    assert created.status_code == 201, created.text
    admin2 = web_login("admin2@test.local")

    # Admin 2 demotes the first admin: allowed, because Admin 2 remains.
    users = admin2.get("/api/v1/users?role=ADMIN").json()["items"]
    first = next(u for u in users if u["id"] == ctx.admin_id)
    demoted = admin2.patch(
        f"/api/v1/users/{ctx.admin_id}/access", json={"role": "SUPERVISOR", "serviceAreaId": None, "expectedVersion": first["version"]}
    )
    assert demoted.status_code == 200, demoted.text
    # The demoted admin was signed out everywhere.
    assert admin.get("/api/v1/me").status_code == 401

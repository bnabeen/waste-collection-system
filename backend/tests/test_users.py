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


def test_invited_collector_accepts_and_signs_in_on_mobile(client, ctx):
    admin = web_login("admin@test.local")
    invite = admin.post(
        "/api/v1/staff-invitations",
        json={"displayName": "Team 02", "email": "Team02@Test.local", "role": "COLLECTOR", "serviceAreaId": ctx.ward_a},
    )
    assert invite.status_code == 201, invite.text
    assert invite.json()["user"]["status"] == "INVITED"
    token = invite.json()["inviteUrl"].split("/invite/")[1]

    # Invited accounts cannot sign in yet.
    assert client.post("/api/v1/auth/login", json={"identifier": "team02@test.local", "password": PASSWORD}).status_code == 401

    info = client.get(f"/api/v1/invitations/{token}").json()["invitation"]
    assert (info["email"], info["role"], info["serviceArea"]) == ("team02@test.local", "COLLECTOR", "Ward A")

    accept = client.post(f"/api/v1/invitations/{token}/accept", json={"password": PASSWORD})
    assert accept.status_code == 200
    assert accept.json()["user"]["status"] == "ACTIVE"
    # Single use.
    assert client.post(f"/api/v1/invitations/{token}/accept", json={"password": PASSWORD}).status_code == 404

    login = client.post("/api/v1/auth/login", json={"identifier": "team02@test.local", "password": PASSWORD, "client": "mobile"})
    assert login.status_code == 200
    assert login.json()["user"]["primaryRole"] == "COLLECTOR"


def test_reissuing_an_invitation_disables_the_old_link(client, ctx):
    admin = web_login("admin@test.local")
    invite = admin.post(
        "/api/v1/staff-invitations",
        json={"displayName": "Supervisor", "email": "sup@test.local", "role": "SUPERVISOR", "serviceAreaId": None},
    ).json()
    old_token = invite["inviteUrl"].split("/invite/")[1]
    again = admin.post(f"/api/v1/users/{invite['user']['id']}/invitations")
    assert again.status_code == 201
    assert client.get(f"/api/v1/invitations/{old_token}").status_code == 404
    new_token = again.json()["inviteUrl"].split("/invite/")[1]
    assert client.get(f"/api/v1/invitations/{new_token}").status_code == 200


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
    second = admin.post(
        "/api/v1/staff-invitations", json={"displayName": "Admin 2", "email": "admin2@test.local", "role": "ADMIN", "serviceAreaId": None}
    ).json()
    token = second["inviteUrl"].split("/invite/")[1]
    client.post(f"/api/v1/invitations/{token}/accept", json={"password": PASSWORD})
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

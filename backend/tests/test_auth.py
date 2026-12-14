from conftest import ORIGIN, PASSWORD, count_audit, web_login


def test_registers_a_resident_on_mobile_with_bearer_token_and_audit(client, ctx):
    res = client.post(
        "/api/v1/auth/register",
        json={"displayName": "Sita Sharma", "phone": "+977 9812345678", "serviceAreaId": ctx.ward_a, "password": PASSWORD, "client": "mobile"},
    )
    assert res.status_code == 201, res.text
    user = res.json()["user"]
    assert user["displayName"] == "Sita Sharma"
    assert user["phone"] == "9812345678"
    assert user["primaryRole"] == "RESIDENT"
    assert user["status"] == "ACTIVE"
    assert user["serviceArea"]["name"] == "Ward A"
    assert "passwordHash" not in user and "password_hash" not in user
    token = res.json()["session"]["token"]
    assert isinstance(token, str)

    me = client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["user"]["displayName"] == "Sita Sharma"
    assert count_audit("auth.register") == 1


def test_rejects_invalid_fields_and_a_duplicate_phone(client, ctx):
    bad = client.post("/api/v1/auth/register", json={"displayName": "A", "phone": "123", "serviceAreaId": "nope", "password": "short"})
    assert bad.status_code == 422
    body = bad.json()["error"]
    assert body["code"] == "VALIDATION_FAILED"
    assert sorted(d["field"] for d in body["details"]) == ["displayName", "password", "phone", "serviceAreaId"]
    messages = {d["field"]: d["message"] for d in body["details"]}
    assert messages["phone"] == "Enter a 10-digit mobile number starting with 98 or 97."
    assert messages["serviceAreaId"] == "Select your service area."

    ok = {"displayName": "Ram", "phone": "9800000011", "serviceAreaId": ctx.ward_a, "password": PASSWORD}
    assert client.post("/api/v1/auth/register", json=ok).status_code == 201
    dup = client.post("/api/v1/auth/register", json=ok)
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "ACCOUNT_EXISTS"


def test_logs_in_by_phone_or_email_and_web_gets_only_an_httponly_cookie(client, ctx):
    client.post(
        "/api/v1/auth/register",
        json={"displayName": "Ram", "phone": "9800000011", "email": "Ram@Example.com", "serviceAreaId": ctx.ward_a, "password": PASSWORD},
    )

    web = client.post("/api/v1/auth/login", headers={"Origin": ORIGIN}, json={"identifier": "ram@example.com", "password": PASSWORD})
    assert web.status_code == 200
    assert "token" not in web.json()["session"]
    cookie = web.headers["set-cookie"]
    assert cookie.startswith("sw_session=") and "HttpOnly" in cookie

    mobile = client.post("/api/v1/auth/login", json={"identifier": "9800000011", "password": PASSWORD, "client": "mobile"})
    assert mobile.status_code == 200
    assert mobile.json()["session"]["token"]


def test_same_generic_error_for_wrong_password_and_unknown_account(client, ctx):
    wrong = client.post("/api/v1/auth/login", json={"identifier": "admin@test.local", "password": "wrong-password"})
    unknown = client.post("/api/v1/auth/login", json={"identifier": "nobody@test.local", "password": "wrong-password"})
    assert wrong.status_code == 401 and unknown.status_code == 401
    assert wrong.json()["error"]["message"] == unknown.json()["error"]["message"]


def test_logout_revokes_the_session(ctx):
    browser = web_login("admin@test.local")
    assert browser.get("/api/v1/me").status_code == 200
    assert browser.post("/api/v1/auth/logout").status_code == 204
    assert browser.get("/api/v1/me").status_code == 401


def test_blocks_state_changing_requests_from_an_unknown_origin(client, ctx):
    res = client.post(
        "/api/v1/auth/login", headers={"Origin": "https://evil.example"}, json={"identifier": "admin@test.local", "password": PASSWORD}
    )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN"


def test_lists_active_service_areas_publicly(client, ctx):
    res = client.get("/api/v1/service-areas")
    assert [a["name"] for a in res.json()["items"]] == ["Ward A", "Ward B"]


def test_unknown_endpoint_and_bad_json_use_the_error_envelope(client, ctx):
    missing = client.get("/api/v1/does-not-exist")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "NOT_FOUND"
    assert missing.json()["error"]["requestId"]

    bad = client.post("/api/v1/auth/login", content=b"{not json", headers={"Content-Type": "application/json"})
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "BAD_JSON"

# SafaiRoute API

The FastAPI backend from the proposal (§5.1.3 software requirements): Python, FastAPI, SQLAlchemy 2,
Alembic, PostgreSQL 16, Pydantic, argon2. So far it covers **accounts and sign-in** for all three user
types (citizen/resident, driver/collector, municipal admin) and connects the admin portal and the mobile app.
Zones, requests and reports, routes, GPS tracking and notifications are not built yet (see `../PROGRESS.md`).

> **History:** this API was first written in Node.js (Express + Prisma) and moved to FastAPI on
> 14 December 2026 to match the proposal. The endpoints, JSON shapes, error format and database tables
> did not change, so the admin portal and mobile app needed no changes.

## Run (PowerShell, inside `backend/`)

Needs Python 3.12+ and Docker Desktop (running).

```powershell
Copy-Item .env.example .env
```

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r requirements.txt
```

```powershell
docker compose up -d --build         # first run builds Postgres 16 + PostGIS (docker/db.Dockerfile)
```

```powershell
.venv\Scripts\python -m alembic upgrade head
```

```powershell
.venv\Scripts\python -m app.seed
```

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 4000
```

- API: `http://localhost:4000`, health check `/health`.
- **Interactive API docs (Swagger UI): `http://localhost:4000/docs`**, useful for demos and testing.
- Tests use the separate `smartwaste_test` database (the container must be running):

```powershell
.venv\Scripts\python -m pytest
```

**Database created by the old Node backend?** The tables are identical, so don't recreate them. Mark the
database as migrated once: `.venv\Scripts\python -m alembic stamp 0001`. The leftover `_prisma_migrations`
table is unused and can be dropped.

**Seeded accounts** (password = `SEED_PASSWORD` in `.env`): `admin@safairoute.local` (ADMIN, all wards),
`collector@safairoute.local` (COLLECTOR, Ward A), `resident@safairoute.local` / `9800000001` (RESIDENT, Ward A).

## Code layout

| Path | What it holds |
| --- | --- |
| `app/main.py` | `create_app()`: middleware, error handlers, routers under `/api/v1` |
| `app/config.py` | Settings from `.env`, checked at start-up |
| `app/db.py` | Database engine and one session per request |
| `app/models.py` | Tables as SQLAlchemy classes |
| `app/errors.py` | `AppError` and the error envelope |
| `app/middleware.py` | Request id, security headers, body size limit, CSRF origin check, CORS |
| `app/lib/` | `authz.py` (sign-in check, roles, ward scope), `security.py` (argon2, tokens), `geo.py` (PostGIS: GeoJSON checks, point-in-zone lookup), `audit.py`, `rate_limit.py`, `contact.py` |
| `app/modules/<name>/` | One folder per feature: `router.py` (HTTP), `schemas.py` (request validation), `service.py` (logic and database) |
| `alembic/versions/` | Database migrations |
| `tests/` | pytest tests against the test database |

## Database (migrations `0001` and `0002`)

| Table | Purpose |
| --- | --- |
| `organizations` | Operating municipality (time zone `Asia/Kathmandu`) |
| `service_areas` | Wards (seed: Ward A, B, C). `boundary` is the union of the ward's active zones |
| `zones` | Collection zones in a ward, `boundary` MultiPolygon (SRID 4326, GiST index). Active zones may not overlap. Seed: A1/A2, B1/B2, C1/C2 (demo rectangles at Balkumari, Lalitpur) |
| `collection_locations` | Points vehicles serve: `location` Point (SRID 4326), zone found automatically. A resident has one active home location |
| `users` | Every account: residents, collectors, supervisors, admins. `status` INVITED / ACTIVE / SUSPENDED, `version` for optimistic locking |
| `role_assignments` | Role + scope: ORGANIZATION-wide or one SERVICE_AREA |
| `sessions` | SHA-256 hash of each session token, expiry, revocation, IP, user agent |
| `invitations` | Single-use staff invitation links (hash only) |
| `audit_events` | Login, registration, invitation, access and status changes |

Extra CHECK constraints (in `0001_auth_init.sql`): role scope matches its area, email or phone present,
email stored lower-case, a password is required for every non-invited account.

## Endpoints (`/api/v1`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `POST /auth/register` | Public (rate limited) | Resident self-registration: name, phone, password, and either `location` `{latitude, longitude}` (zone and ward found from it, saved as the home location) or `serviceAreaId` |
| `POST /auth/login` | Public (rate limited) | Email or phone + password. `client: "web"` sets the HttpOnly `sw_session` cookie; `client: "mobile"` returns the token once |
| `POST /auth/logout` | Signed in | Revoke the session, clear the cookie |
| `GET /me` | Signed in | Account, roles and service area |
| `GET /service-areas` | Public | Active wards (id, code, name) for the registration form |
| `GET /zones/locate?latitude=&longitude=` | Public | Zone and ward containing a point; 404 `OUTSIDE_SERVICE_AREA` |
| `GET /zones` | Admin; supervisor (own areas) | Zones with GeoJSON boundary, area in m², location count. `serviceAreaId`, `includeInactive` |
| `POST /zones` | Admin | Create a zone: `code`, `name`, `serviceAreaId`, `boundary` (GeoJSON Polygon or MultiPolygon). 409 `ZONE_OVERLAP` |
| `PATCH /zones/{id}` | Admin | Rename, redraw or (de)activate (`expectedVersion` required). Locations are re-assigned to the zone that now contains them |
| `GET /collection-locations` | Admin; supervisor (own areas) | Active locations with coordinates, zone, ward, resident. `serviceAreaId`, `zoneId`, `limit` ≤ 1000 |
| `POST /collection-locations` | Admin | Add a collection point with no account (for example a shared bin spot) |
| `GET /me/location`, `PUT /me/location` | Resident | Own home location; moving it into another ward also moves the resident's ward |
| `GET /users` | Admin; supervisor (own areas) | List with `q`, `role`, `status`, `serviceAreaId`, cursor pagination (`limit` ≤ 100) |
| `POST /staff-invitations` | Admin | Create an INVITED collector / supervisor / admin and a 72-hour invitation link |
| `POST /users/{id}/invitations` | Admin | New link for a pending invitation |
| `GET /invitations/{token}` | Link holder | What the accept page shows |
| `POST /invitations/{token}/accept` | Link holder | Set password, account becomes ACTIVE |
| `PATCH /users/{id}/access` | Admin | Change role and ward (`expectedVersion` required; signs the user out) |
| `POST /users/{id}/suspend`, `/reactivate` | Admin | Suspend (revokes sessions) or reactivate (`expectedVersion` required) |

Errors use the design's envelope `{ "error": { "code", "message", "requestId", "details" } }`
(400 `BAD_JSON`, 401 `UNAUTHENTICATED` / `INVALID_CREDENTIALS`, 403 `FORBIDDEN`, 404 `NOT_FOUND` /
`INVITATION_INVALID`, 409 `VERSION_CONFLICT` / `ACCOUNT_EXISTS` / `LAST_ADMIN` / `DUPLICATE`,
422 `VALIDATION_FAILED` with `details: [{ field, message }]`, 429 `RATE_LIMITED`).

Safety rules enforced: generic login error with equal timing for unknown accounts, origin check on
state-changing requests, admins cannot change their own access, the last active admin cannot be removed
or suspended, access changes and suspension revoke the user's sessions.

## Where this differs from the proposal and `backend-foundation.md`

1. **Express → FastAPI (14 December 2026).** `backend-foundation.md` planned Node/Express/Prisma; the
   proposal names FastAPI. The API now follows the proposal. Same endpoints, JSON and tables.
2. **Email is optional, phone is unique.** The mobile "Create account" screen registers residents by phone
   number only, so `users.email` is nullable and `(organization_id, phone)` is unique. A CHECK requires one of them.
3. **Mobile sessions use a bearer token.** The design uses an HttpOnly cookie. The mobile app cannot rely on
   cookies, so `client: "mobile"` returns the same opaque session token once; the app keeps it in
   `expo-secure-store` and sends `Authorization: Bearer …`. Same `sessions` table, same revocation. Mobile
   sessions last 30 days, web sessions 12 hours.
4. **Resident self-registration** (`POST /auth/register`) is added; the design's catalog lists only staff invitations.
5. **`invitations.user_id`** links an invitation to the INVITED user row, so admins see invited staff in Users at once.
6. **Invitation links are shown to the admin** instead of being emailed, because the notifications module is not built yet.
7. **`GET /service-areas` is public** and read-only, because registration needs the ward list before sign-in.
8. **Role changes replace the assignment** (old one recorded in `audit_events`) instead of closing it with `effective_until`.
9. **Password reset is not implemented** (needs SMS/email delivery). The app's Reset password screen says so.
10. Single organization: sign-in looks up the email or phone without an organization selector.
11. **PostGIS is built into our own image** (`docker/db.Dockerfile`: `postgres:16` plus the PostGIS package) instead of `postgis/postgis`, because that image's different system libraries caused a text-sorting (collation) mismatch with the existing data. Run `docker compose up -d --build` after pulling.
12. **Zone boundaries are demo rectangles.** The real ward and zone map of the study area still has to be drawn (for example traced in QGIS / geojson.io from OpenStreetMap) and loaded through `POST /zones`.

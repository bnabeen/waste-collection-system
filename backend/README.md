# SafaiRoute API

The FastAPI backend from the proposal (§5.1.3 software requirements): Python, FastAPI, SQLAlchemy 2,
Alembic, PostgreSQL 16 + PostGIS, Pydantic, argon2. So far it covers **accounts and sign-in** for all three user
types (citizen/resident, driver/collector, municipal admin), **zones and collection locations**, and **citizen
requests and reports** (GPS point, timestamp, photos). Verification, priority scoring, routes, GPS tracking and
notifications are not built yet (see `../PROGRESS.md`).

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

## Database (migrations `0001`–`0003`)

| Table | Purpose |
| --- | --- |
| `organizations` | Operating municipality (time zone `Asia/Kathmandu`) |
| `service_areas` | Wards (seed: Ward A, B, C). `boundary` is the union of the ward's active zones |
| `zones` | Collection zones in a ward, `boundary` MultiPolygon (SRID 4326, GiST index). Active zones may not overlap. Seed: one test zone, P1, a 50 m circle around Aksharaa School, Sundarichowk, Pepsicola (the earlier A1–C2 demo rectangles at Balkumari are switched off) |
| `collection_locations` | Points vehicles serve: `location` Point (SRID 4326), zone found automatically. A resident has one active home location |
| `users` | Every account: residents, collectors, supervisors, admins. `status` INVITED / ACTIVE / SUSPENDED, `version` for optimistic locking |
| `role_assignments` | Role + scope: ORGANIZATION-wide or one SERVICE_AREA |
| `sessions` | SHA-256 hash of each session token, expiry, revocation, IP, user agent |
| `invitations` | Single-use staff invitation links (hash only) |
| `audit_events` | Login, registration, invitation, access and status changes, zone changes, new reports |
| `reports` | Citizen requests and reports: `number` (shown as `R-0001`), category, description, waste amount, `location` Point + GPS accuracy + source (`GPS` or `HOME`), `captured_at` (phone time) and `created_at` (server time), status `SUBMITTED / VERIFIED / ASSIGNED / CLOSED / REJECTED`, `urgency` 1–5, verifier, assigned collector, `version` |
| `report_events` | Append-only status history; `public_message` for the citizen, `internal_note` for staff only |
| `report_photos` | Photo files in `UPLOAD_DIR` (random file name, type, size, SHA-256); `report_id` empty until a report claims the photo |
| `vehicle_positions` | Every GPS reading a collector's phone sent: `location` Point, accuracy, speed, heading, `recorded_at` (phone) and `received_at` (server), `trip_id`, `accepted` and `reject_reason` (`POOR_ACCURACY`, `IMPOSSIBLE_JUMP`, `OUT_OF_ORDER`, `STALE`, `FUTURE_TIME`). Rejected readings are kept so the raw and filtered tracks can be compared |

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
| `POST /report-photos` | Resident | Multipart field `file`: JPEG, PNG or WebP, at most 5 MB (type read from the file's first bytes). Returns `{ photo: { id, url } }`. Unattached photos are deleted after a day. 413 `PHOTO_TOO_LARGE`, 415 `UNSUPPORTED_PHOTO` |
| `GET /report-photos/{id}` | Uploader; reporter, assigned collector, admin/supervisor of the report's ward | The image file (otherwise 404) |
| `POST /reports` | Resident (10 per hour) | `category`, `description`, `wasteAmount` (`SMALL`/`MEDIUM`/`LARGE`), `location` `{latitude, longitude, accuracyM}` **or** `useHomeLocation: true`, `capturedAt` (ISO time with zone, not in the future, at most 7 days old), `photoIds` (≤ 3). Zone and ward are found from the point |
| `GET /reports` | Resident: own; collector: assigned to them; admin/supervisor: own wards | Newest first. `status`, `open=true`, `serviceAreaId`, `limit` ≤ 500. Staff also get the reporter's name and phone and `priority { score, factors }`. `sort=priority` (staff only): the **priority list**, VERIFIED and ASSIGNED reports by score, highest first |
| `GET /reports/{id}` | Reporter, assigned collector, admin/supervisor of the ward | Report with `history`; staff also see `internalNote` and `assignedTo` |
| `POST /reports/{id}/verify` | Admin; supervisor of the ward | SUBMITTED → VERIFIED with `urgency` 1–5 (priority score input) |
| `POST /reports/{id}/reject` | Admin; supervisor of the ward | SUBMITTED or VERIFIED → REJECTED; `reason` is shown to the citizen |
| `POST /reports/{id}/assign` | Admin; supervisor of the ward | VERIFIED or ASSIGNED → ASSIGNED; `collectorId` must be an active collector of the ward (or organization-wide). 422 on `collectorId`, 409 `NO_CHANGE` |
| `POST /reports/{id}/close` | Admin; supervisor of the ward | VERIFIED or ASSIGNED → CLOSED; `resolution` is shown to the citizen |
| `POST /tracking/positions` | Collector | Batch of 1–100 GPS readings (`latitude`, `longitude`, `accuracyM`, `speedMps`, `headingDeg`, `recordedAt`) plus optional `tripId`. Every reading is stored; the filter marks each one kept or dropped. Returns `{ accepted, rejected: { REASON: count } }` |
| `GET /tracking/live` | Admin; supervisor (collectors of their wards) | Latest kept position of each collector who shared in the last 10 minutes |
| `GET /tracking/collectors/{id}/positions` | Admin; supervisor of the collector's ward | Raw and filtered track: every reading of the last `hours` (1–72, default 12) with `accepted` and `rejectReason` |
| `GET /tracking/my-vehicles` | Resident | Vehicles serving the resident's ward that shared in the last 5 minutes: latest position only (no track), `distanceM` and `etaMinutes` from the home location, `near` within 200 m. Nearest first |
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
12. **Testing uses one small area.** The seed creates ward "Sundarichowk, Pepsicola" with one zone, a circle of 50 m radius around Aksharaa School (OpenStreetMap: 27.697516 N, 85.3674499 E), and switches every other ward and zone off (kept, not deleted; staff and residents of those wards are moved to the test ward). Only points inside the circle get a zone, so registration and reports must be made on site (phone GPS error is often 5–20 m, which matters at this size). The full study-ward map can be traced later (QGIS / geojson.io from OpenStreetMap) and loaded through `POST /zones`.
13. **Report statuses follow the proposal**, not `sysem-design.md` §7.2: the proposal says the municipality will
    "verify, assign, monitor, and close" cases, so the states are SUBMITTED → VERIFIED → ASSIGNED → CLOSED, plus
    REJECTED. §7.2's Open / In progress / Resolved / Duplicate states are not used. Every action
    (`verify`, `reject`, `assign`, `close`) takes `expectedVersion` and an optional staff-only `internalNote`;
    a wrong status gives 409 `INVALID_STATUS`.
14. **Photo upload is two steps** (`POST /report-photos`, then `photoIds` in `POST /reports`) instead of the
    design's upload-permission flow (§15.2), because photos are stored on the API server's disk, not in object storage.
    No virus scanning or EXIF removal yet; files are private and only served after a permission check.
15. **Vehicle GPS comes from the collector's phone** (proposal §5.2.3 allows a phone for testing; the ESP32 device is
    task T22). The filter (`app/modules/tracking/gps_filter.py`, supervisor suggestion S-2) uses the team's
    thresholds: accuracy worse than 30 m, a jump faster than 25 m/s (90 km/h) after subtracting both accuracy
    radii, a time more than 2 minutes ahead of the server or more than 1 hour old, and a reading not newer than the
    last kept one. A dropped jump does not become the reference, so one bad fix cannot drag the track. The phone
    also drops readings worse than 30 m before sending. Snapping to roads (OSRM `match`) is task T19.
    Tracking runs only while the route screen is open (foreground), not as a background service.
16. **The resident's arrival time is a rough estimate**: straight-line distance × 1.4 (road factor) at 15 km/h,
    rounded up, until OSRM road distances are added (T8). Residents see only the latest position of vehicles
    serving their ward, never the track. The mobile map uses OpenStreetMap tiles with the required attribution;
    heavy use needs our own tile server or a provider (OSM tile usage policy).

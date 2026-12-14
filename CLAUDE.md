# CLAUDE.md

This file guides Claude Code (claude.ai/code) when it works in this repository.

## Project

**SafaiRoute**, a smart waste collection and dynamic route management system and a BCA 6th semester project (CAPJ356). The repository holds three independent projects (one Python, two npm). There is no root `package.json` and no workspace tooling, so run every command from inside the project's folder.

| Folder | What it is | Stack |
| --- | --- | --- |
| `backend/` | REST API (`/api/v1`) | Python 3.12+, FastAPI, SQLAlchemy 2, GeoAlchemy2, Alembic, PostgreSQL 16 + PostGIS (Docker), Pydantic 2, argon2-cffi, pytest |
| `admin-portal/` | Web admin for staff | React 19, Vite, react-router-dom 7, Vitest, Playwright |
| `mobile/` | Resident and collector app | Expo SDK 58, React Native 0.88, Expo Router, TypeScript strict |

## Required workflow for every task

1. **Check the proposal first.** `Project_Proposal_Formatted (2).docx` (the approved proposal) is the primary source for scope, requirements, the algorithm (§5.3.3, including the exact priority weights) and the timeline. The defence slides in `../Proposal Defence PPT/` name the tools (OSRM, OR-Tools, PostGIS, FCM). Then read the matching sections of `sysem-design.md`. If the design and the proposal disagree, follow the proposal and point out the conflict.
2. **After finishing a task, update the tracking documents:**
   - `PROGRESS.md`: module status, the completed-work log (with date), and next steps.
   - `sysem-design.md`: the status note and change record, plus any section whose design changed.
   - `SUPERVISOR-LOG.md`: mark a supervisor suggestion as in progress or done when the work addresses it. Add new visits when the team reports them (dates in BS).

Design documents at the root are the source of truth for planned behaviour, below the proposal:
- `sysem-design.md` (the filename has a typo) covers the full system design: requirements, domain states, the API error contract (§12.5), security and the roadmap.
- `backend-foundation.md` is the Phase 1 backend plan: data model, extra SQL constraints and security rules. It was written for Node/Express/Prisma; the backend moved to FastAPI on 2026-12-14 to match the proposal, so treat its code samples as design only. Code comments cite its sections, for example `backend-foundation.md §3.2`.
- `backend/README.md` lists **where the implementation deliberately differs** from the proposal and `backend-foundation.md`. Read it before you change auth or the user model.

### Current implementation status

Real so far: the **auth/accounts slice** (sign-in, resident registration, staff invitations, user administration), **zones and collection locations** (PostGIS; the resident's zone is found from their GPS point at registration) and **citizen requests and reports** (GPS point with accuracy, capture time, photos, waste amount) with municipal verification and **priority scoring** (algorithm stage 2, `backend/app/modules/reports/priority.py`, the proposal's exact weights), **vehicle GPS tracking** (`backend/app/modules/tracking/`: filtered readings from the collector's phone, live positions, raw vs filtered track, the resident's nearest vehicle), and **vehicles and collection routes** (`backend/app/modules/fleet/`, `backend/app/modules/routing/`: algorithm stages 3–5, i.e. clustering, Google OR-Tools optimization, OSRM or estimated distances, publishing to the driver, driver stop actions, incidents and dynamic re-optimization; see "Route planning" in `backend/README.md`).
- The backend has the auth, users, service-area, zones, locations, reports, tracking, fleet (vehicles) and routing modules (report photos are stored in `UPLOAD_DIR`, default `backend/uploads/`). Scheduling, notifications and analytics are not built. Road distances come from OSRM only when `OSRM_URL` is set; no OSRM server is running yet, so routes use an estimate and say so. The only active ward is the seeded test area (see "Test area").
- In the admin portal, sign-in, the invitation-accept page (`/invite/:token`), **Users**, **Reports** (`src/reports.tsx`: verify, reject, assign, close) the **collection zones** panel on Settings (`src/zones.tsx`), and on Routes the **route planning** panel (`src/routes.tsx`: waiting demand, generate, publish, route map, reorder, re-optimize, incidents), the **Vehicles** panel (`src/fleet.tsx`) and the **live tracking** panel (`src/tracking.tsx`) call the API. Both draw on Google Maps (Maps JavaScript API, `src/googleMap.tsx`); the key is `VITE_GOOGLE_MAPS_API_KEY` in the git-ignored `admin-portal/.env.local` (see `.env.example`). Without a key the maps show a message instead. Playwright blocks Google, so tests need no key. The portal has no demo data: Overview links to the live pages, and Collections and Analytics show "Not built yet" until their backend modules exist.
- In the mobile app, sign-in, registration (with "Use my current location" via `expo-location`), sign-out the resident's reports (Report, My reports, details, Home's recent activity; `src/api/reports.ts`), the collector's location sharing across the Route tab (`src/hooks/useLocationSharing.ts`, `src/hooks/routeSharing.tsx`; the Route and Stop details maps use `LiveMap` with demo stop coordinates) and the resident's live vehicle map (`resident/schedule/vehicle.tsx`, `src/components/ui/LiveMap.tsx` with OpenStreetMap tiles) call the API. Schedules, notifications, routes and stops come from `src/mocks/data.ts` through `src/store/appStore.ts`; the driver endpoints (`GET /routes/mine`, start, arrive, complete, skip, incidents) exist but the collector screens don't call them yet.
- Password reset is not implemented anywhere, because it needs SMS or email delivery.

## Commands

### Backend (`backend/`, needs Docker Desktop)
```
Copy-Item .env.example .env                              # first time only
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
docker compose up -d --build                              # Postgres 16 + PostGIS on host port 5433 (not 5432)
.venv\Scripts\python -m alembic upgrade head
.venv\Scripts\python -m app.seed                          # one test area (Sundarichowk, Pepsicola, 1 km zone P1), admin, two collectors, resident, two vehicles with a depot (password = SEED_PASSWORD)
.venv\Scripts\python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 4000   # /health, Swagger UI at /docs
.venv\Scripts\python -m pytest                            # against the smartwaste_test DB
.venv\Scripts\python -m pytest tests/test_users.py        # one file
.venv\Scripts\python -m pytest -k "suspending"            # tests whose name matches
.venv\Scripts\python -m alembic revision -m "add zones"   # new migration, then fill in upgrade()/downgrade()
```
`tests/conftest.py` points the app at `TEST_DATABASE_URL`, runs `alembic upgrade head` once per run, and the `ctx` fixture truncates every table and seeds one organization, Ward A, Ward B (zones A1 and B1, see `IN_A` / `IN_B` / `OUTSIDE` points) and an admin before each test. `web_login()` signs in like the portal (with `Origin`). The database container must be up.

### Admin portal (`admin-portal/`)
```
npm ci
npm run dev                 # http://127.0.0.1:5173; Vite proxies /api to API_URL (default http://127.0.0.1:4000)
npm run typecheck           # tsc -b
npm test                    # vitest on src/ (data.test.ts)
npm run test:e2e            # Playwright; mocks the API in tests/mockApi.ts, so no backend is needed
npm run build
```
The `Set-Location` path in `admin-portal/README.md` is stale and points to an old location.

### Mobile (`mobile/`)
```
npm install
npx expo start              # press w for web
npm run typecheck
npx expo lint
npx expo install <pkg>      # always use this instead of npm install for new packages
```
`mobile/AGENTS.md` applies here. Expo changes between SDK releases, so check the versioned docs (`https://docs.expo.dev/versions/v58.0.0/`) instead of working from memory. Never create or edit `ios/` or `android/` by hand. Run lint and typecheck before you call a task done.

`.claude/launch.json` defines launch configurations for all three apps.

### Ports (fixed; keep them)
| App | Port | Talks to |
| --- | --- | --- |
| Backend API | 4000 | PostgreSQL on 5433 (Docker) |
| Admin portal (Vite) | 5173 (`strictPort`, fails rather than moving) | API through the `/api` proxy (`admin-portal/src/http.ts`) |
| Mobile web / Metro | 8081 | API on port 4000 of the same host (`mobile/src/api/config.ts`) |

`CORS_ORIGIN` in `backend/.env` lists the portal and mobile-web origins on these ports. If you change a port, change it in all of these places.

### Test area
The seed (`app/seed.py`) sets up **one test area**: ward "Sundarichowk, Pepsicola" with zone P1, a circle of 1 km radius around Aksharaa School (27.697516, 85.3674499). It switches every other ward and zone off (nothing is deleted) and moves their staff and residents to the test ward. Registration and reports find a zone only inside that circle.

## Backend architecture

- `app/main.py` contains `create_app()`, which builds the FastAPI app without starting a server; uvicorn and the tests both use it. Middleware (outermost first): CORS (`CORS_ORIGIN` list, credentials), request context (request id, `X-Request-Id`, security headers, logging), then `guard` (CSRF origin check, 100 KB body limit). All routers mount under `/api/v1`. Swagger UI is at `/docs` outside production.
- Each feature lives in `app/modules/<name>/`: `router.py` (HTTP, dependencies), `schemas.py` (Pydantic request models), `service.py` (logic and database) and, for users, `dto.py` (response shapes). Small features can be a single module file (`modules/service_areas.py`).
- **JSON is camelCase, Python is snake_case.** Request models extend `CamelModel` from `app/schemas.py` (alias generator). Use its helpers for friendly validation messages: `Text(min, max, message)`, `UuidField(message)`, `Email`, `Phone`. Responses are plain dicts built with camelCase keys; format datetimes with `iso()` from `app/lib/request_info.py`.
- **Errors:** raise `AppError(status, code, message, details)` or the helpers `not_found`, `forbidden`, `conflict`, `unauthenticated`, `field_error` from `app/errors.py`. Handlers produce the envelope `{ error: { code, message, requestId, details } }`. Pydantic validation becomes 422 `VALIDATION_FAILED` with `details: [{ field, message }]` (field = camelCase name, location prefix removed). Invalid JSON becomes 400 `BAD_JSON`, a unique violation 409 `DUPLICATE`, unknown routes 404 `NOT_FOUND`. Both clients read `details` to show errors on individual form fields.
- **Env:** `app/config.py` (`pydantic-settings`) reads `backend/.env` once. Add every new variable there and to `.env.example`. `DATABASE_URL` is a plain `postgresql://` URL; `sqlalchemy_url()` switches it to the psycopg 3 driver.
- **Database:** sync SQLAlchemy 2 ORM in `app/models.py`, one session per request (`get_db` in `app/db.py`). A service makes all its writes, records them with `write_audit(db, request, ...)`, then calls `db.commit()` once, so the change and its audit event are atomic. Migrations live in `alembic/versions/`; `0001` runs `0001_auth_init.sql`, the original schema.
- **Sessions:** opaque random tokens; the `sessions` table stores only their SHA-256 hash (`app/lib/security.py`). Login with `client: "web"` sets the HttpOnly `sw_session` cookie and lasts 12h. Login with `client: "mobile"` returns the token once, the app sends it as `Authorization: Bearer`, and it lasts 30 days. The `require_auth` dependency (`CurrentUser` type alias) accepts either form, rejects revoked, expired or non-ACTIVE users, and returns an `AuthContext`.
- **Authorization:** roles are `RESIDENT | COLLECTOR | SUPERVISOR | ADMIN`, stored in `role_assignments` with a scope of either ORGANIZATION (`service_area_id is None` in `AuthContext`) or one SERVICE_AREA (ward). Use `assert_any_role`, `has_role` and `area_scope` from `app/lib/authz.py`. `area_scope` returns `'ALL'` or the list of allowed area ids, for filtering lists.
- **CSRF:** the `guard` middleware rejects state-changing requests whose `Origin` header is not in `CORS_ORIGIN`. Native mobile requests send no Origin.
- **Mutations:** user updates use optimistic locking. The client sends `expectedVersion`; the service runs `UPDATE ... WHERE id = ? AND version = ?` and increments `version`, answering 409 `VERSION_CONFLICT` if no row matched.
- **Rules to keep:** a failed login gives a generic error with equal timing whether or not the account exists. Admins cannot change their own access. The last active admin cannot be suspended or demoted (`LAST_ADMIN`). Changing a user's access or suspending them revokes all their sessions. Public sign-in and registration are rate limited per IP (`app/lib/rate_limit.py`, off in tests).
- **Geometry:** PostGIS, SRID 4326 (GPS). `app/lib/geo.py` validates GeoJSON boundaries (`Boundary`), builds points (`point_sql`, note `ST_MakePoint(longitude, latitude)`), and `find_zone()` does the point-in-zone lookup. API point objects use named `latitude`/`longitude`; GeoJSON positions are `[longitude, latitude]`. Active zones must not overlap (409 `ZONE_OVERLAP`).
- **Schema:** some CHECK constraints exist only in the migration SQL: each user needs an email or phone, emails are stored in lowercase, role scope must match the area, and non-invited users must have a password. Residents can register by phone alone. `users.email` is nullable and `(organization_id, phone)` is unique. The system serves a single organization with time zone `Asia/Kathmandu`.

## Admin portal architecture

- `src/http.ts` holds the real API client (`api<T>()`, `ApiError`, `authApi`, `usersApi`) and DTO types that mirror `backend/app/modules/users/dto.py`. Keep the two in sync. It sends `credentials: 'include'` and uses relative `/api/v1`, which the Vite proxy forwards, so the cookie is same-origin. A 401 on a protected call dispatches the `auth:expired` window event.
- `src/auth.tsx` contains the login and invitation-accept pages. `src/users.tsx` is the live Users page, which polls every 15s. `src/zones.tsx` is the live zones panel on Settings; `src/geo.ts` converts between "latitude, longitude" text and GeoJSON (`[longitude, latitude]`) and projects zones onto the SVG map. `src/App.tsx` holds routing, the Overview links and the "Not built yet" placeholders. `src/components.tsx` holds shared UI; `src/csv.ts` builds CSV exports.
- Design tokens and responsive styles live in `src/styles.css`. The Figma SVG icons are in `public/assets/`. The UI still uses the brand name "SmartWaste".
- Only ADMIN and SUPERVISOR accounts can use the portal. Residents and collectors are sent to the mobile app.

## Mobile architecture

- Expo Router routes live in `src/app/`: `(auth)/` for welcome, sign-in, create-account and reset-password, plus `resident/` and `collector/`. Those two are real path segments, not route groups, because both contain a `profile` route, and in route groups those would resolve to the same URL. Detail screens sit in stacks inside their tab (`components/navigation/TabStack.tsx`), so the tab bar stays visible. `src/app/index.tsx` redirects by role.
- `src/store/appStore.ts` is a small custom store built on `useSyncExternalStore`. Read from it with `useAppStore(selector)` and change it through `actions.*`. It holds the session (`status`, `user`, `role`) and the mock domain data. `actions.restoreSession()` runs in the root layout before the splash screen hides. ADMIN and SUPERVISOR accounts are refused in the app.
- `src/api/`: `client.ts` (`api<T>()`, `ApiError.field(name)` for per-field errors), `auth.ts`, `tokenStore.ts` (expo-secure-store on native, in-memory only on web) and `config.ts`. The API base URL comes from `EXPO_PUBLIC_API_URL`, or else Metro's host IP on port 4000, so Expo Go on the same Wi-Fi works.
- `src/theme/theme.ts` holds all colours, spacing, radii and typography, taken from Figma. **Screens must use theme tokens and never hard-code colours or sizes.** Reusable UI is exported from `src/components/ui/index.ts`. Status labels and chip tones are in `src/lib/status.ts`, form validators in `src/lib/validation.ts`.
- The path alias `@/*` maps to `src/*`.
- The Figma source is the file `dM570xMu2qJyM4H5cAoNGx`. `mobile/README.md` maps each route and component to its Figma frame. Mock data copies the Figma frames, and dates and times are shown in Asia/Kathmandu.

## Cross-cutting conventions

- When you add a backend endpoint that a client uses, update the backend README's endpoint table, the client's typed wrapper (`admin-portal/src/http.ts` or `mobile/src/api/`), and for the portal also `admin-portal/tests/mockApi.ts` so the Playwright tests keep passing.
- Seeded accounts: `admin@safairoute.local`, `collector@safairoute.local` and `collector-b@safairoute.local` (both in the test ward), and `resident@safairoute.local` / `9800000001` (home inside the test zone). Their password is `SEED_PASSWORD` from `backend/.env`. Seeded vehicles: `BA 1 KHA 1234` (1500 kg, driven by `collector@`) and `BA 1 KHA 5678` (1000 kg, `collector-b@`), depot inside the test zone.

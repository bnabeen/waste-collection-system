# SafaiRoute: Progress Tracker

Tracks every module and task, mapped back to the approved proposal. Update it at the end of every task.

**Sources, in order of authority**
1. **Proposal:** `Project_Proposal_Formatted (2).docx`, with the defence slides in `../Proposal Defence PPT/SafaiRoute_Proposal_Defence.pptx`. This is the primary source for scope, requirements and the algorithm (§5.3.3).
2. **`sysem-design.md`:** the detailed design. It must not contradict the proposal.
3. **`backend-foundation.md`:** the Phase 1 backend plan. Deliberate differences are listed in `backend/README.md`.

Supervisor visits and their suggestions are in [`SUPERVISOR-LOG.md`](SUPERVISOR-LOG.md).

**Last updated:** 2026-12-14

---

## 1. Proposal timeline (proposal §6)

| SDLC phase | Start | End | Status |
| --- | --- | --- | --- |
| 1. Requirement analysis | 2026-10-01 | 2026-10-15 | Done |
| 2. System analysis | 2026-10-15 | 2026-10-29 | Done |
| 3. System design | 2026-10-29 | 2026-11-19 | Done (Figma, `sysem-design.md`, `backend-foundation.md`) |
| 4. Coding and development | 2026-11-19 | **2026-12-31** | **In progress.** Accounts, zones and citizen reports are built |
| 5. Testing and evaluation | 2026-12-31 | 2027-01-14 | Not started |
| 6. Implementation and documentation | 2027-01-14 | 2027-01-28 | Not started |

## 2. Technology: proposal vs. what is built

The examiners will compare the final report with the proposal, so explain each difference in the report.

| Part | Proposal | Built | Status |
| --- | --- | --- | --- |
| Citizen and driver app | Flutter (Dart) | Expo / React Native (TypeScript) | **Differs.** Record the reason |
| Admin dashboard | React.js | React 19 + Vite | Matches |
| Backend | FastAPI (Python) | FastAPI + SQLAlchemy 2 + Alembic (Python) | **Matches** (moved from Express on 2026-12-14) |
| Database | PostgreSQL + PostGIS | PostgreSQL 16 + PostGIS 3 (own image, `backend/docker/db.Dockerfile`) | **Matches** (PostGIS added 2026-12-14) |
| Map and road data | OpenStreetMap | Admin portal maps use Google Maps (Maps JavaScript API); the mobile app uses OpenStreetMap tiles | **Differs** for the admin maps. Record the reason |
| Routing engine | OSRM | OSRM client built (`table` for distances and times, `route` for the path, `OSRM_URL`); no OSRM server running yet, so distances are estimated (straight line × 1.4 at 15 km/h) | Partial: needs a local OSRM server with the Nepal OSM extract |
| Route optimization | Google OR-Tools | OR-Tools 9 in the backend (`routing/optimizer.py`): capacity, shift, priority-weighted arrival, drop penalties | **Matches** |
| Notifications | Firebase Cloud Messaging | Not built | Not started |
| Vehicle GPS | ESP32 + GPS module (phone allowed in testing, §5.2.3) | Collector's phone (expo-location, high accuracy) | Phone done; ESP32 not started |
| Version control | Git + GitHub | Git | Done |

## 3. Module tracker

Status values: **Done**, **Partial**, **Demo** (UI on sample data only), **Not started**.

### 3.1 Citizen (proposal §5.1.3)

| Requirement | Backend | Mobile app | Status |
| --- | --- | --- | --- |
| Registration and authentication | Done | Done | **Done** |
| Find the citizen's collection zone from their location | Done (point-in-zone lookup, home location saved) | Done ("Use my current location"; ward picker kept as fallback) | **Done** (demo zone map) |
| View collection schedule for their area | Not started | Demo (`src/mocks/data.ts`) | Demo |
| Notification before scheduled collection | Not started | Not started | Not started |
| Notification when the vehicle is approaching | Not started | Not started | Not started |
| See the collection vehicle live on a map (distance, rough arrival time) | Done (`GET /tracking/my-vehicles`, vehicles of the resident's ward only) | Done (Home card, Schedule → "Where is the collection vehicle?", OpenStreetMap map) | **Done** (arrival time is straight-line until OSRM) |
| Request additional collection | Done (category `ADDITIONAL_COLLECTION`) | Done (Report screen) | **Done** |
| Report missed collection, illegal dumping, roadside waste (GPS, timestamp, photo, description) | Done (GPS point + accuracy, capture time, photos, waste amount; zone found from the point) | Done (GPS captured on open, camera or gallery photo, home location fallback) | **Done** |
| Track status of own requests and reports | Done (`GET /reports`, history) | Done (My reports, details with history and photo) | **Done** (verify / assign / close / reject messages show in the history) |

### 3.2 Municipal administrator (proposal §5.1.3)

| Requirement | Backend | Admin portal | Status |
| --- | --- | --- | --- |
| Admin login | Done | Done | **Done** |
| Staff accounts, invitations, roles, suspend | Done | Done (Users page) | **Done** |
| Manage wards and collection zones | Done (zones API with polygons, overlap check, audit) | Done (Settings: zone map, add, edit, (de)activate) | **Done** (demo boundaries until the real study-ward map is drawn) |
| Manage collection requests and reports (verify, assign, close) | Done (verify with urgency 1–5, reject, assign to a ward collector, close; version check; staff notes) | Done (live Reports page) | **Done** |
| Register and manage vehicles and drivers | Done (vehicles with capacity, depot, status, one driver each) | Done (Routes → Vehicles) | **Done** |
| Manage collection schedules | Not started | Not started (Collections shows "Not built yet") | Not started |
| Generate optimized routes | Done (stages 3–5: clustering, OR-Tools, re-optimization) | Done (Routes: waiting demand on the map, generate, review, publish, reorder, re-optimize, cancel, report problems) | **Done** (estimated distances until OSRM runs) |
| Live vehicle location and route progress on the dashboard | Done (live positions, raw and filtered track; route progress and vehicle position on the route) | Done (Routes: route map with stop states and the vehicle; live tracking panel) | **Done** |
| Reports and statistics | Not started | Not started (Overview links to the live pages; Analytics shows "Not built yet") | Not started |

### 3.3 Driver / collector (proposal §5.1.3)

| Requirement | Backend | Mobile app | Status |
| --- | --- | --- | --- |
| Secure login | Done | Done | **Done** |
| View assigned route and upcoming collection zones | Done (`GET /routes/mine`, stops, path, revisions) | Real street map of the stops with the collector's live position; the stops themselves are still demo data | Partial (mobile screens not on the API yet, T11) |
| Mark collection zones completed (arrival and completion time) | Done (start route, arrive, complete with collected kg, skip with reason) | Demo | Partial (T11) |
| Share vehicle location by GPS | Done (filtered and stored, every reading kept with its reason) | Done (Route screen: high accuracy, every ~5 s / 10 m, pause button, sent/dropped counts) | **Done** (foreground only; phone GPS, ESP32 is T22) |
| Report road blockage, delay, vehicle problem | Done (`POST /routes/{id}/incidents`; staff can also report for the driver in the portal) | Not started | Partial (mobile screen is T16) |

### 3.4 Algorithm (proposal §5.3.3)

| Stage | Proposal definition | Status |
| --- | --- | --- |
| 1. Preprocessing | Vehicle GPS, scheduled zones, verified requests, coordinates, road network, capacity; normalize factors | Not started |
| 2. Priority scoring | `0.30·Urgency + 0.25·WaitingTime + 0.20·WasteAmount + 0.15·SanitationRisk + 0.10·MissedHistory`, rank by score | **Done** (`backend/app/modules/reports/priority.py`; `GET /reports?sort=priority`) |
| 3. Demand aggregation | Group nearby requests into clusters; total demand per cluster; clusters become collection points | **Done** (`routing/clustering.py`: priority-seeded radius grouping, 75 m default; `GET /routes/demand`) |
| 4. Route optimization | Start at vehicle location; road distance and time, capacity, time windows, priority; vehicle-routing algorithm (OR-Tools + OSRM per slides) | **Done** (`routing/optimizer.py`, `distances.py`; start = fresh GPS or depot; OSRM when configured, else estimate) |
| 5. Dynamic re-optimization | Recalculate the remaining route on: new high-priority request, road blockage, breakdown, major delay, capacity threshold | **Done** (`routing/service.py`: all five triggers plus staff edits; done stops stay fixed; every revision stored with its reason) |

### 3.5 Cross-cutting

| Item | Status | Notes |
| --- | --- | --- |
| Role-based access (resident, collector, supervisor, admin; ward scope) | Done | `backend/app/lib/authz.py` |
| Audit log of admin actions | Done for accounts | Extend to every new module |
| Error format with per-field errors | Done | `sysem-design.md` §12.5 |
| Password reset | Not started | Needs SMS or email delivery |
| Backend tests | Done for auth, users, zones, locations, reports, the report workflow, priority scoring, tracking, vehicles and routes (87 pytest tests) | Add tests for each new module |
| Map data (PostGIS) | Done | Zones and locations in SRID 4326. Testing is limited to one area: Sundarichowk, Pepsicola, zone P1 = 1 km circle around Aksharaa School; other wards switched off |
| Admin portal end-to-end tests | Done | Playwright, with a fake API (11 tests, including zones, the report workflow, routes and vehicles) |

## 4. Completed work log

Dates are AD, taken from the files and git history.

| Date | Work | Where |
| --- | --- | --- |
| 2026-10 | Proposal submitted and defended | `../01 Proposal Draft/`, `../Proposal Defence PPT/` |
| 2026-11-30 | Figma designs; admin portal frontend on demo data (7 pages, tests); `sysem-design.md` written | `admin-portal/`, `sysem-design.md` |
| 2026-12-07 | First commit: admin portal, design docs, `backend-foundation.md` | commit `0c8e849` |
| 2026-12-07 | Auth backend (sign-in, resident registration, staff invitations, user admin, audit, tests); mobile app (Expo, Figma screens, real sign-in, registration and sign-out); admin portal sign-in, invite page and live Users page | commit `a234032` |
| 2026-12-14 | Added this tracker and `SUPERVISOR-LOG.md`; corrected the status note in `sysem-design.md` | `PROGRESS.md`, `SUPERVISOR-LOG.md` |
| 2026-12-14 | Planned tasks T1–T23 and D1–D4; set the mid-defence scope (§5.1) against the proposal and the syllabus | `PROGRESS.md` §5 |
| 2026-12-14 | **Backend moved from Express/Prisma to FastAPI** (proposal §5.1.3): same endpoints, JSON, error format and tables; Alembic migrations; 16 pytest tests pass; sign-in checked through the admin portal proxy and as the mobile app | `backend/` |
| 2026-12-14 | **V1 (T1 backend, T2): PostGIS, zones, collection locations.** Database image now has PostGIS; migration `0002` adds `zones` (polygons, no overlaps) and `collection_locations` (points); 6 demo zones seeded; `GET /zones/locate`, zone and location admin endpoints, `PUT /me/location`; registration accepts a GPS point and finds the zone and ward (proposal §5.3.1 step 1). Mobile sign-up has "Use my current location" (`expo-location`). 25 pytest tests pass; sign-up checked in the browser (point in Zone B1 → Ward B) | `backend/`, `mobile/` |
| 2026-12-14 | **V1 finished: admin zone management.** Settings page shows a zone map drawn from the PostGIS boundaries and resident locations, a zone table (ward, area, locations, status), and add / edit / (de)activate on the live API; overlaps are rejected by the server. Boundary text helpers with unit tests; Playwright test for zones. Checked in the browser against the real backend | `admin-portal/src/zones.tsx`, `src/geo.ts` |
| 2026-12-14 | **V2 (T4): citizen requests and reports.** Migration `0003` (`reports`, `report_events`, `report_photos`); photo upload (JPEG/PNG/WebP ≤ 5 MB, type checked from the file bytes, private storage, served after a permission check); `POST/GET /reports` with GPS point + accuracy, capture time, waste amount, home-location fallback, zone from the point, 10 reports/hour limit; columns ready for verification (V3) and the priority score (V4); sanitation-risk table per category. Mobile Report, My reports, details and Home on the API; camera or gallery photo. 34 pytest tests pass; checked in the browser (report in Zone B1 with GPS ±12 m) and with a real photo upload | `backend/app/modules/reports/`, `mobile/src/app/resident/report/` |
| 2026-12-14 | **V3 (T5): municipal verification.** `POST /reports/{id}/verify` (urgency 1–5), `/reject` (reason shown to the citizen), `/assign` (active collector of the report's ward, or organization-wide; reassign allowed), `/close` (resolution shown to the citizen); allowed only for admins or supervisors of the ward, with `expectedVersion` (409 `VERSION_CONFLICT`) and status rules (409 `INVALID_STATUS`); each step writes a history event, an optional staff-only note and an audit event. Collectors see the reports assigned to them. Admin portal **Reports page on the API** (`src/reports.tsx`: Open filter by default, ward/status/search, details with GPS link, reporter contact, photos and history, CSV). Seed adds a Ward B collector (`collector-b@safairoute.local`). 39 pytest and 9 Playwright tests pass; checked in the browser: verified and assigned R-0001 in the portal and saw each step in the resident's app | `backend/app/modules/reports/service.py`, `admin-portal/src/reports.tsx` |
| 2026-12-14 | **Admin portal: all demo data removed.** Deleted `src/data.ts` (sample reports, schedules, routes, users, settings, analytics) and `src/api.ts` (its `localStorage` repository; the old `smartwaste-demo-v1` key is cleared on sign-in), the sample chart, stat tiles and the illustrative Figma route map (`Chart`, `Stats`, `RouteMap`, five SVGs). Overview now links to the live pages; Collections and Analytics say "Not built yet"; Routes keeps live tracking with a "Not built yet" note for planning; Settings is the live zones panel only. The CSV helper moved to `src/csv.ts`; exports are named `<page>.csv`. Playwright: the schedule, route and demo-settings tests are replaced by one that checks no sample data is shown | `admin-portal/src/App.tsx`, `components.tsx`, `csv.ts`, `styles.css`, `tests/portal.spec.ts` |
| 2026-12-14 | **Google Maps in the admin portal; test area widened to 1 km.** The admin zone map and live-tracking track now use the Google Maps JavaScript API (`src/googleMap.tsx`: polygons, lines, accuracy circle, advanced markers; refits only when a point leaves the view; clear message when the key is missing or rejected). Key in git-ignored `admin-portal/.env.local`. Test zone P1 is now a 1 km circle (3.14 km²) around Aksharaa School; the seed keeps it in step with `RADIUS_M`. Old test data deleted on request: 2 reports (with their events and photo) and 352 GPS readings. Checked with a simulated walk: 22 kept, the planted jump and 45 m reading dropped. 53 pytest, 6 vitest, 9 Playwright pass | `admin-portal/src/googleMap.tsx`, `backend/app/seed.py` |
| 2026-12-14 | **One test area and real maps in the admin portal.** Seed now sets up a single test ward, "Sundarichowk, Pepsicola", with zone P1: a 50 m circle (≈0.78 ha) around Aksharaa School (OpenStreetMap 27.697516, 85.3674499; the OSM data pasted in chat pointed to a school of the same name in Chennai, so the Pepsicola node was used). Wards A–C and zones A1–C2 are switched off, not deleted; staff and residents in them were moved to the test ward; Resident 01's home moved inside the circle. Admin portal: new `StreetMap` (OpenStreetMap tiles + SVG overlay, `src/streetMap.tsx`, tile maths in `src/geo.ts`) used by the Settings zone map (switched-off zones hidden unless asked for) and the Routes live-tracking track (period selector, default last hour; accuracy circle; labels never stack). Ports fixed: API 4000, portal 5173 (`strictPort` in `vite.config.ts`), mobile web 8081. Checked in the browser with a simulated walk around the school (16 kept; the planted 450 m jump and a 45 m reading dropped). 53 pytest, 9 vitest, 10 Playwright pass | `backend/app/seed.py`, `admin-portal/src/streetMap.tsx` |
| 2026-12-14 | **Collector map on real streets.** The drawn route picture is replaced by the OpenStreetMap view (`LiveMap`) on the collector's Route and Stop details screens: numbered stops coloured by state (collected, next, pending, problem), a straight line between stops in order, the collector's own position with its GPS accuracy, tap a stop to open it; Stop details shows the distance from the vehicle and a "Directions in Maps" button. Demo stops now have demo coordinates inside the seeded Ward A/B zones. Location sharing now stays on across the whole Route tab (it used to stop when a stop was opened). Fixed tiles staying invisible on web when they came from the cache (no fade-in). Typecheck and lint pass; checked in the browser | `mobile/src/components/ui/LiveMap.tsx`, `mobile/src/hooks/routeSharing.tsx`, `mobile/src/app/collector/route/` |
| 2026-12-14 | **V5 (T12) [S-2]: driver GPS sharing with accuracy filtering, and live vehicle for residents.** Migration `0004` (`vehicle_positions`, every reading kept with `accepted` / `reject_reason`). Filter in `tracking/gps_filter.py`: accuracy > 30 m, jump > 25 m/s after subtracting both accuracy radii (a dropped jump is not used as the reference), time > 2 min ahead or > 1 h old, out of order. `POST /tracking/positions` (batches), `GET /tracking/live`, `GET /tracking/collectors/{id}/positions` (raw vs filtered), `GET /tracking/my-vehicles` (resident: nearest vehicle of their ward, distance, rough arrival time, "near" within 200 m). Mobile: collector Route screen shares location while open (high accuracy, ~5 s / 10 m, phone drops > 30 m, upload every 10 s, pause/resume, sent/dropped counts); resident Home card and a live map screen (OpenStreetMap tiles, home and vehicle markers, accuracy ring) refreshed every 5 s. Portal Routes page: live tracking panel with the raw and filtered track and each dropped reading labelled with its reason. 53 pytest and 10 Playwright tests pass; checked in the browser with a simulated walk (a 1.1 km jump and a 55 m reading dropped; the resident saw the vehicle approach and the "near" notice). On web, location is read with the browser API directly because expo-location 58.0.24 stops its own web watch after the first reading | `backend/app/modules/tracking/`, `mobile/src/hooks/useLocationSharing.ts`, `mobile/src/app/resident/schedule/vehicle.tsx`, `admin-portal/src/tracking.tsx` |
| 2026-12-14 | **Route module (T3, T7, T8, T9, T10, T13, T15; T11 and T16 backend): vehicles and algorithm stages 3–5.** Migration `0005` (`vehicles`, `routes`, `route_revisions`, `route_stops`, `route_stop_items`, `route_incidents`; one live route per vehicle and per driver, one live reservation per report). Vehicles API (capacity, depot, driver, status). Stage 3 clustering (`routing/clustering.py`), distances from OSRM or an estimate (`distances.py`), stage 4 with Google OR-Tools (`optimizer.py`: capacity, shift, priority-weighted arrival times, drop penalties), routes proposed → published to the driver (reports become ASSIGNED and the citizen sees the route) → driver start / arrive / complete (reports CLOSED) / skip. Stage 5 re-plans the remaining stops on a new high-priority request (score ≥ 50 at verification), road blockage, vehicle breakdown (handover to the nearest available vehicle), delay (reported, or detected from GPS: next stop > 15 min late), and 90 % load (unload at the depot first); every revision is kept with its reason. Portal Routes page: waiting demand and clusters on Google Maps, generate → review → publish, route map with numbered stops and the vehicle, reorder/remove stops, re-optimize, cancel with confirmation, report problems for the driver, plan history; Vehicles panel; Reports show the route a report is on and announce a high-priority request joining a route. Seed adds two test vehicles and a depot. 87 pytest (17 algorithm + 17 route API tests new), 8 vitest and 11 Playwright tests pass; checked in the browser against the real backend (plan, publish, 20-minute delay → revision 2, cancel) | `backend/app/modules/routing/`, `backend/app/modules/fleet/`, `admin-portal/src/routes.tsx`, `src/fleet.tsx` |
| 2026-12-14 | **V4 (T6): priority scoring, algorithm stage 2.** Pure function `priority()` with the proposal's exact weights and the normalization table above; missed-collection history counted with PostGIS within 50 m over 30 days; every staff report DTO carries `priority { score, factors[] }` for VERIFIED/ASSIGNED reports; `GET /reports?sort=priority` returns the priority list (input for route planning). Portal Reports page sorts highest priority first, shows a Priority column and a factor-by-factor breakdown table. 7 new tests (formula, worked example, caps, ranking through the API, nearby history); 46 pytest and 9 Playwright tests pass; checked in the browser on real data | `backend/app/modules/reports/priority.py`, `admin-portal/src/reports.tsx` |

## 5. Task plan

Status values: **Todo**, **In progress**, **Done**. Supervisor suggestions are marked **[S-n]**, see `SUPERVISOR-LOG.md`. Do tasks in ID order; each one depends on the tasks above it.

### 5.0 Next phase: supervisor visit 3

**Visit date:** to be confirmed (assumed about one week after visit 2, like visits 1→2). Adjust the scope when the date is known.

**Theme:** "Citizen demand reaches the municipality, gets ranked by the algorithm, and the vehicle can be tracked." This covers proposal §5.3.1 steps 2–4 and §5.3.3 stage 2, and responds to both supervisor suggestions.

| # | Task | From | What to show the supervisor | Priority |
| --- | --- | --- | --- | --- |
| V1 | PostGIS, ward zones (polygons) and collection locations with coordinates; the citizen's zone is found from their location | T1, T2 | Seeded study-ward zones; registering a resident from a map pin or GPS point puts them in the right zone | Must · **Done 2026-12-14** (real study-ward boundaries still needed from the team) |
| V2 | Citizen requests and reports: type, description, **GPS point and timestamp captured automatically**, photo, estimated waste amount (small / medium / large) | T4 | Submit a missed-collection report with a photo from the mobile app | Must · **Done 2026-12-14** |
| V3 | Admin verification: verify (set urgency 1–5), reject, assign, close; status history; citizen sees the status | T5 | The Reports page in the admin portal on real data; the citizen's "My reports" updates | Must · **Done 2026-12-14** |
| V4 | **Priority scoring (algorithm stage 2)** with the proposal's exact weights; unit-tested function; admin list sorted by score with each factor shown | T6 | Two verified requests ranked differently, with the score breakdown explained | Must · **Done 2026-12-14** |
| V5 | **[S-2] Driver GPS sharing with accuracy filtering**: high-accuracy mode, drop readings worse than ~30 m, drop impossible jumps (speed check), send every ~5 s / 10 m while the route screen is open | T12 | Raw vs. filtered points for the same walk; explain each filter | Must · **Done 2026-12-14** (plus the resident's live vehicle view) |
| V6 | **[S-1] In-app notifications, first part**: a notification record when a report changes status; notification list in the mobile app | T14 | Admin verifies a report → the citizen sees a notification | Should |
| V7 | Vehicles: number, capacity, status; assign a driver | T3 | Admin vehicle list | Should · **Done 2026-12-14** |
| V9 | **Route planning, algorithm stages 3–5** (went beyond the visit-3 plan) | T7–T10, T13, T15 | Waiting requests clustered on the map → "Generate route" → publish; report a road blockage or delay and show the new revision and its reason | Extra · **Done 2026-12-14** (driver screens in the app still to do) |
| V8 | Diagrams for the report: use case, ER diagram, report-lifecycle state diagram | D2 | Printouts or slides | Should |

**Data needed by the priority score** (design V2–V3 around it so V4 needs no schema change):

| Factor (weight) | Source | Normalized to 0–1 |
| --- | --- | --- |
| Urgency (0.30) | Set by the admin when verifying, 1–5 | value ÷ 5 |
| Waiting time (0.25) | Time since verification | hours ÷ 72, capped at 1 |
| Estimated waste amount (0.20) | Chosen by the citizen | small 0.33, medium 0.66, large 1 |
| Sanitation risk (0.15) | Fixed per report type: illegal dumping 0.9, roadside pile 0.8, overflowing bin 0.7, missed collection 0.6, other 0.5, extra-collection request 0.4 (`backend/app/modules/reports/categories.py`) | table value |
| Missed-collection history (0.10) | Other missed-collection reports (not rejected) within **50 m** in the last 30 days (PostGIS `ST_DWithin`) | count ÷ 3, capped at 1 |

The normalization rules are the team's addition; the proposal gives only the weights. Explain them in the report. The score is shown out of 100 (sum of weight × value × 100) and is computed on every read, because the waiting time grows. Only VERIFIED and ASSIGNED reports are scored.

**Worked example** (from `backend/tests/test_priority.py`): urgency 4 (0.8), waited 36 h (0.5), large (1.0), illegal dumping (0.9), 1 nearby miss (0.333) → 24.0 + 12.5 + 20.0 + 13.5 + 3.3 = **73.3**.

**Technical notes**
- Changing the Docker image to `postgis/postgis:16` keeps the existing data (same PostgreSQL major version). The migration runs `CREATE EXTENSION postgis`.
- Photo upload needs its own endpoint that is exempt from the 100 KB JSON body limit; store files under `backend/uploads/` for development, with a size and type check.
- Mobile needs `expo-location` (`npx expo install expo-location`). Tracking only while the app is open is enough for this visit; background tracking needs a development build.

**Demo script for the visit (about 5 minutes)**
1. Resident registers → zone found from their location.
2. Resident submits a report with a photo; GPS and time are filled in automatically.
3. Admin verifies it and sets urgency → priority list re-ranks; explain the formula.
4. Resident sees the status change and a notification.
5. Driver opens the route screen and walks → admin sees filtered GPS points.
6. Admin generates a route from the waiting requests, publishes it, then reports a road blockage → the route is re-planned around it (revision 2, with the reason).

**Questions to ask the supervisor**
1. Route optimization: stage 4 now uses Google OR-Tools as in the proposal (our own model; stages 3 and 5 are our own code). Is that enough, or should we also write our own heuristic and compare it with OR-Tools?
2. Is phone GPS acceptable for the prototype, or is the ESP32 device expected?
3. Is the change from Flutter to React Native acceptable if explained in the report?
4. Mid-term defence date and what the progress report must contain.

### 5.1 Mid-term defence scope (milestone M1)

The syllabus says the mid-term defence is in the **12th week** of the semester, with a **progress report**. In the second evaluation stage, 50% is work done ("implementation, understanding of methods used, amount of work performed") and 20% is documentation.

**Goal for mid-defence:** demonstrate one complete, real chain from start to finish, using real data and the team's own algorithm:

> a citizen reports or requests (with GPS and photo) → admin verifies → priority score ranks the requests → nearby requests are clustered → a route is generated and shown on a real map → the driver sees the route, shares GPS and marks stops done → the admin sees the vehicle move live.

| ID | Task | Proposal ref | Deliverable | Status |
| --- | --- | --- | --- | --- |
| T1 | Switch DB to PostGIS; add zones (ward polygons) and collection locations with coordinates | §4.1, §5.3.1 step 1 | Migration, seed for the study ward, API, admin Settings uses real data | **Done**; testing uses one 50 m test zone at Sundarichowk, Pepsicola (seed). The full study-ward map can be loaded through Settings or `POST /zones` once traced |
| T2 | Find the citizen's zone automatically from their location at registration | §5.3.1 step 1 | Registration takes a map pin or GPS point; backend looks up the zone | **Done** (GPS point; a map pin can be added with the map work in T11) |
| T3 | Vehicles (number, capacity, status) and driver assignment | §5.1.3 municipal | API + admin page replacing the demo fleet data | **Done** (plus depot; seed has two test vehicles) |
| T4 | Citizen requests and reports: type, description, GPS point, timestamp, photo upload | §5.1.3 citizen, §5.3.1 step 2 | API + mobile report and request screens on real data | **Done** |
| T5 | Admin verification flow: verify, reject, assign, close; citizen sees status | §5.3.1 steps 2 and 6 | Admin Reports page on real data; status history | **Done** |
| T6 | **Algorithm stage 2: priority scoring** with the proposal's exact weights; factors normalized to 0–1 | §5.3.3 step 2 | Pure function + unit tests; admin list sorted by score, showing each factor | **Done** |
| T7 | **Algorithm stage 3: demand aggregation** (cluster nearby verified requests; total demand per cluster) | §5.3.3 step 3 | Clustering function + unit tests; clusters shown on the admin map | **Done** |
| T8 | Distance and travel time between points (OSRM, with Haversine as fallback) | §5.3.3 step 4 | Distance-matrix service + tests | **Done** in code; a local OSRM server is still to be set up (needs a download), so routes use the estimate |
| T9 | **Algorithm stage 4: route optimization** from the vehicle's position, with capacity and priority | §5.3.3 step 4 | Route generator + unit tests; admin "Generate route" → review → publish | **Done** (OR-Tools; see §6 on own implementation vs OR-Tools) |
| T10 | Real map in the admin portal: zones, requests, clusters, route line | §4.1 | Replaces the static drawing on the Routes page | **Done** (Google Maps: zones, GPS track, waiting requests by priority, clusters, depots, route line, numbered stops, blockages, vehicle) |
| T11 | Driver app: assigned route, stop list and map, mark stop arrived and completed | §5.1.3 driver, §5.3.1 step 6 | Collector screens on real data; arrival and completion times saved | **In progress**: backend done (`/routes/mine`, start, arrive, complete, skip); mobile screens still use demo stops |
| T12 | **[S-2]** Driver GPS sharing with accuracy filtering (high-accuracy mode, discard poor readings, reject impossible jumps) | §5.1.3 driver, §4.2 | Location API + mobile background or foreground tracking | **Done** (foreground, while the route screen is open) |
| T13 | Live vehicle position on the admin map | §5.3.1 step 4 | Admin map updates every few seconds | **Done** (route map shows the vehicle and stop states, refreshed every 10 s; tracking panel shows the track) |
| T14 | **[S-1]** Notifications, first part: notification records + in-app list; sent on report status change | §4.1 | API + notification screen in the mobile app | Todo |
| D1 | Progress report: chapters 1–3 complete, chapter 4 partial, following the syllabus format | Syllabus | Report draft | Todo |
| D2 | Diagrams: use case, ER or class, DFD or activity, sequence for the route flow, architecture | Syllabus ch. 3 | Diagram files for the report | Todo |
| D3 | Mid-defence slides + demo script with seeded demo data | Syllabus | Slides + a repeatable demo | Todo |

### 5.2 After mid-defence (milestone M2, final defence)

| ID | Task | Proposal ref | Status |
| --- | --- | --- | --- |
| T15 | **Algorithm stage 5: dynamic re-optimization** on new high-priority request, road blockage, breakdown, major delay, capacity threshold; completed stops stay fixed | §5.3.3 step 5 | **Done** (backend and portal) |
| T16 | Driver reports road blockage, delay, vehicle problem (these trigger T15) | §5.1.3 driver | **In progress**: API done and staff can report from the portal; mobile screen to do |
| T17 | Collection schedules per zone; citizen schedule screen on real data | §5.1.3 citizen | Todo |
| T18 | **[S-1]** Push notifications (FCM): before scheduled collection, vehicle approaching (distance check against citizen's location), status updates | §4.1 | Todo |
| T19 | **[S-2]** Snap GPS trail to roads (OSRM `match`) | §4.2 | Todo |
| T20 | Reports and statistics: collection progress, requests, complaints, route distance, vehicle performance | §5.1.3 municipal, §8 | Todo |
| T21 | Replace all remaining demo pages (Overview, Analytics, Collections) with real data | — | Partial: demo data removed 2026-12-14; the pages fill in as T7–T8 and T20 land |
| T22 | ESP32 + GPS module sending location to the same API (optional if phone GPS is accepted) | §5.1.3 hardware | Todo |
| T23 | Testing chapter: unit test cases (algorithms), system test cases (end-to-end flows) | Syllabus ch. 4 | Todo |
| D4 | Final report, appendices (screenshots, supervisor log sheet), final slides | Syllabus | Todo |

## 6. Open decisions

- **Mid-defence date:** the syllabus says week 12 of the semester. Confirm the actual date and plan the tasks above around it.
- **Route algorithm: own implementation or OR-Tools.** The syllabus asks students to "implement algorithms" and to write their own modules rather than rely on APIs or plugins unless unavoidable. The proposal and the defence slides name OR-Tools for route optimization. **Built (2026-12-14):** stages 2, 3 and 5 are our own code (priority scoring, clustering, the re-optimization rules); stage 4 builds its own model (capacity, shift, priority-weighted arrival, drop penalties) and solves it with OR-Tools. If the supervisor wants stage 4 written by hand too, add our own heuristic (nearest neighbour by priority + 2-opt) next to OR-Tools and compare the two in the testing chapter. Confirm with the supervisor.
- **OSRM server.** Needs the Nepal extract from Geofabrik and the OSRM Docker image (a download the team has to approve). Until then, distances are estimated and the route says so.
- How to explain in the report the move from Flutter to Expo / React Native (the backend now matches the proposal).
- ESP32 GPS device, or phone GPS only for the prototype.
- Expo Go can't receive push notifications on Android from SDK 53, so FCM testing needs a development build.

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
| 4. Coding and development | 2026-11-19 | **2026-12-31** | **In progress.** Only the accounts and sign-in part is built |
| 5. Testing and evaluation | 2026-12-31 | 2027-01-14 | Not started |
| 6. Implementation and documentation | 2027-01-14 | 2027-01-28 | Not started |

## 2. Technology: proposal vs. what is built

The examiners will compare the final report with the proposal, so explain each difference in the report.

| Part | Proposal | Built | Status |
| --- | --- | --- | --- |
| Citizen and driver app | Flutter (Dart) | Expo / React Native (TypeScript) | **Differs.** Record the reason |
| Admin dashboard | React.js | React 19 + Vite | Matches |
| Backend | FastAPI (Python) | FastAPI + SQLAlchemy 2 + Alembic (Python) | **Matches** (moved from Express on 2026-12-14) |
| Database | PostgreSQL + PostGIS | PostgreSQL 16, **no PostGIS yet** | Partial. Switch the image to `postgis/postgis:16` |
| Map and road data | OpenStreetMap | Not built (admin map is a static drawing) | Not started |
| Routing engine | OSRM | Not built | Not started |
| Route optimization | Google OR-Tools | Not built | Not started. The backend is Python, so OR-Tools can run in-process if used |
| Notifications | Firebase Cloud Messaging | Not built | Not started |
| Vehicle GPS | ESP32 + GPS module (phone allowed in testing, §5.2.3) | Not built | Not started |
| Version control | Git + GitHub | Git | Done |

## 3. Module tracker

Status values: **Done**, **Partial**, **Demo** (UI on sample data only), **Not started**.

### 3.1 Citizen (proposal §5.1.3)

| Requirement | Backend | Mobile app | Status |
| --- | --- | --- | --- |
| Registration and authentication | Done | Done | **Done** |
| Find the citizen's collection zone from their location | Not started (registration picks a ward from a list) | Ward picker | Partial |
| View collection schedule for their area | Not started | Demo (`src/mocks/data.ts`) | Demo |
| Notification before scheduled collection | Not started | Not started | Not started |
| Notification when the vehicle is approaching | Not started | Not started | Not started |
| Request additional collection | Not started | Not started | Not started |
| Report missed collection, illegal dumping, roadside waste (GPS, timestamp, photo, description) | Not started | Demo (report screens) | Demo |
| Track status of own requests and reports | Not started | Demo | Demo |

### 3.2 Municipal administrator (proposal §5.1.3)

| Requirement | Backend | Admin portal | Status |
| --- | --- | --- | --- |
| Admin login | Done | Done | **Done** |
| Staff accounts, invitations, roles, suspend | Done | Done (Users page) | **Done** |
| Manage wards and collection zones | Partial (wards list only) | Demo (Settings) | Partial |
| Manage collection requests and reports (verify, assign, close) | Not started | Demo (Reports) | Demo |
| Register and manage vehicles and drivers | Not started (drivers are user accounts) | Demo (Routes) | Partial |
| Manage collection schedules | Not started | Demo (Collections) | Demo |
| Generate optimized routes | Not started | Demo ("Optimize" saves a flag) | Demo |
| Live vehicle location and route progress on the dashboard | Not started | Demo (static drawing) | Demo |
| Reports and statistics | Not started | Demo (Overview, Analytics) | Demo |

### 3.3 Driver / collector (proposal §5.1.3)

| Requirement | Backend | Mobile app | Status |
| --- | --- | --- | --- |
| Secure login | Done | Done | **Done** |
| View assigned route and upcoming collection zones | Not started | Demo | Demo |
| Mark collection zones completed (arrival and completion time) | Not started | Demo | Demo |
| Share vehicle location by GPS | Not started | Not started | Not started |
| Report road blockage, delay, vehicle problem | Not started | Not started | Not started |

### 3.4 Algorithm (proposal §5.3.3)

| Stage | Proposal definition | Status |
| --- | --- | --- |
| 1. Preprocessing | Vehicle GPS, scheduled zones, verified requests, coordinates, road network, capacity; normalize factors | Not started |
| 2. Priority scoring | `0.30·Urgency + 0.25·WaitingTime + 0.20·WasteAmount + 0.15·SanitationRisk + 0.10·MissedHistory`, rank by score | Not started |
| 3. Demand aggregation | Group nearby requests into clusters; total demand per cluster; clusters become collection points | Not started |
| 4. Route optimization | Start at vehicle location; road distance and time, capacity, time windows, priority; vehicle-routing algorithm (OR-Tools + OSRM per slides) | Not started |
| 5. Dynamic re-optimization | Recalculate the remaining route on: new high-priority request, road blockage, breakdown, major delay, capacity threshold | Not started |

### 3.5 Cross-cutting

| Item | Status | Notes |
| --- | --- | --- |
| Role-based access (resident, collector, supervisor, admin; ward scope) | Done | `backend/app/lib/authz.py` |
| Audit log of admin actions | Done for accounts | Extend to every new module |
| Error format with per-field errors | Done | `sysem-design.md` §12.5 |
| Password reset | Not started | Needs SMS or email delivery |
| Backend tests | Done for auth and users (16 pytest tests) | Add tests for each new module |
| Admin portal end-to-end tests | Done | Playwright, with a fake API |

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

## 5. Task plan

Status values: **Todo**, **In progress**, **Done**. Supervisor suggestions are marked **[S-n]**, see `SUPERVISOR-LOG.md`. Do tasks in ID order; each one depends on the tasks above it.

### 5.1 Mid-term defence scope (milestone M1)

The syllabus says the mid-term defence is in the **12th week** of the semester, with a **progress report**. In the second evaluation stage, 50% is work done ("implementation, understanding of methods used, amount of work performed") and 20% is documentation.

**Goal for mid-defence:** demonstrate one complete, real chain from start to finish, using real data and the team's own algorithm:

> a citizen reports or requests (with GPS and photo) → admin verifies → priority score ranks the requests → nearby requests are clustered → a route is generated and shown on a real map → the driver sees the route, shares GPS and marks stops done → the admin sees the vehicle move live.

| ID | Task | Proposal ref | Deliverable | Status |
| --- | --- | --- | --- | --- |
| T1 | Switch DB to PostGIS; add zones (ward polygons) and collection locations with coordinates | §4.1, §5.3.1 step 1 | Migration, seed for the study ward, API, admin Settings uses real data | Todo |
| T2 | Find the citizen's zone automatically from their location at registration | §5.3.1 step 1 | Registration takes a map pin or GPS point; backend looks up the zone | Todo |
| T3 | Vehicles (number, capacity, status) and driver assignment | §5.1.3 municipal | API + admin page replacing the demo fleet data | Todo |
| T4 | Citizen requests and reports: type, description, GPS point, timestamp, photo upload | §5.1.3 citizen, §5.3.1 step 2 | API + mobile report and request screens on real data | Todo |
| T5 | Admin verification flow: verify, reject, assign, close; citizen sees status | §5.3.1 steps 2 and 6 | Admin Reports page on real data; status history | Todo |
| T6 | **Algorithm stage 2: priority scoring** with the proposal's exact weights; factors normalized to 0–1 | §5.3.3 step 2 | Pure function + unit tests; admin list sorted by score, showing each factor | Todo |
| T7 | **Algorithm stage 3: demand aggregation** (cluster nearby verified requests; total demand per cluster) | §5.3.3 step 3 | Clustering function + unit tests; clusters shown on the admin map | Todo |
| T8 | Distance and travel time between points (OSRM, with Haversine as fallback) | §5.3.3 step 4 | Distance-matrix service + tests | Todo |
| T9 | **Algorithm stage 4: route optimization** from the vehicle's position, with capacity and priority | §5.3.3 step 4 | Route generator + unit tests; admin "Generate route" → review → publish | Todo |
| T10 | Real map in the admin portal (OpenStreetMap tiles): zones, requests, clusters, route line | §4.1 | Replaces the static drawing on the Routes page | Todo |
| T11 | Driver app: assigned route, stop list and map, mark stop arrived and completed | §5.1.3 driver, §5.3.1 step 6 | Collector screens on real data; arrival and completion times saved | Todo |
| T12 | **[S-2]** Driver GPS sharing with accuracy filtering (high-accuracy mode, discard poor readings, reject impossible jumps) | §5.1.3 driver, §4.2 | Location API + mobile background or foreground tracking | Todo |
| T13 | Live vehicle position on the admin map | §5.3.1 step 4 | Admin map updates every few seconds | Todo |
| T14 | **[S-1]** Notifications, first part: notification records + in-app list; sent on report status change | §4.1 | API + notification screen in the mobile app | Todo |
| D1 | Progress report: chapters 1–3 complete, chapter 4 partial, following the syllabus format | Syllabus | Report draft | Todo |
| D2 | Diagrams: use case, ER or class, DFD or activity, sequence for the route flow, architecture | Syllabus ch. 3 | Diagram files for the report | Todo |
| D3 | Mid-defence slides + demo script with seeded demo data | Syllabus | Slides + a repeatable demo | Todo |

### 5.2 After mid-defence (milestone M2, final defence)

| ID | Task | Proposal ref | Status |
| --- | --- | --- | --- |
| T15 | **Algorithm stage 5: dynamic re-optimization** on new high-priority request, road blockage, breakdown, major delay, capacity threshold; completed stops stay fixed | §5.3.3 step 5 | Todo |
| T16 | Driver reports road blockage, delay, vehicle problem (these trigger T15) | §5.1.3 driver | Todo |
| T17 | Collection schedules per zone; citizen schedule screen on real data | §5.1.3 citizen | Todo |
| T18 | **[S-1]** Push notifications (FCM): before scheduled collection, vehicle approaching (distance check against citizen's location), status updates | §4.1 | Todo |
| T19 | **[S-2]** Snap GPS trail to roads (OSRM `match`) | §4.2 | Todo |
| T20 | Reports and statistics: collection progress, requests, complaints, route distance, vehicle performance | §5.1.3 municipal, §8 | Todo |
| T21 | Replace all remaining demo pages (Overview, Analytics, Collections) with real data | — | Todo |
| T22 | ESP32 + GPS module sending location to the same API (optional if phone GPS is accepted) | §5.1.3 hardware | Todo |
| T23 | Testing chapter: unit test cases (algorithms), system test cases (end-to-end flows) | Syllabus ch. 4 | Todo |
| D4 | Final report, appendices (screenshots, supervisor log sheet), final slides | Syllabus | Todo |

## 6. Open decisions

- **Mid-defence date:** the syllabus says week 12 of the semester. Confirm the actual date and plan the tasks above around it.
- **Route algorithm: own implementation or OR-Tools.** The syllabus asks students to "implement algorithms" and to write their own modules rather than rely on APIs or plugins unless unavoidable. The proposal names OR-Tools in its tool list but describes the algorithm itself in §5.3.3. Recommendation: write stages 2–5 ourselves (priority scoring, clustering, a vehicle-routing heuristic), and use OSRM only for road distances, since road data can't reasonably be rebuilt. OR-Tools could serve as a benchmark to compare results against. Confirm with the supervisor.
- How to explain in the report the move from Flutter to Expo / React Native (the backend now matches the proposal).
- ESP32 GPS device, or phone GPS only for the prototype.
- Expo Go can't receive push notifications on Android from SDK 53, so FCM testing needs a development build.

# Smart Waste Collection System — Detailed System Design

**Product name:** SmartWaste  
**Document version:** 1.0  
**Prepared:** 30 November 2026  
**Status:** Current implementation record and proposed implementation blueprint  
**Document filename:** `sysem-design.md`, as requested  
**Project:** Smart Waste Collection System

> **Status update (14 December 2026):** the authentication and accounts part is now built: a FastAPI backend (`backend/`, Python, as in the proposal), real sign-in in the admin portal, and a mobile app (`mobile/`) with real sign-in and registration. Collection zones and locations are built on PostGIS, and a new resident's zone is found from their GPS location. Citizen reports (GPS, time, photos), municipal verification (verify, reject, assign, close), priority scoring (algorithm stage 2), driver GPS sharing with accuracy filtering (live vehicle position for admins and for residents of the ward), and **vehicles and collection routes** (algorithm stages 3–5: clustering, route optimization with Google OR-Tools, dynamic re-optimization; §14) are built. The driver's route screens in the mobile app, notifications, schedules and analytics are not. Everything else below is still proposed. See `PROGRESS.md` for the current module-by-module status. The approved project proposal is the primary source for scope and the algorithm; this document must not contradict it.
>
> *Original note (30 November 2026):* The implemented product is currently an admin frontend demo. The backend, database, resident application, collector application, authentication, notification delivery, live tracking, and route optimization described as proposed in this document do not exist in the current codebase. Proposed rules and architecture provide a concrete baseline for the next development stages; they are not evidence of deployed capabilities or approved municipal policies.

## Contents

1. [Purpose and evidence](#1-purpose-and-evidence)
2. [Product vision, goals, and boundaries](#2-product-vision-goals-and-boundaries)
3. [Implementation status](#3-implementation-status)
4. [Actors, roles, and permissions](#4-actors-roles-and-permissions)
5. [Functional requirements](#5-functional-requirements)
6. [User journeys and business workflows](#6-user-journeys-and-business-workflows)
7. [Domain concepts and state transitions](#7-domain-concepts-and-state-transitions)
8. [System architecture](#8-system-architecture)
9. [Frontend design and implementation](#9-frontend-design-and-implementation)
10. [Proposed backend modules](#10-proposed-backend-modules)
11. [Data model and database design](#11-data-model-and-database-design)
12. [API design](#12-api-design)
13. [Scheduling and collection execution](#13-scheduling-and-collection-execution)
14. [Route planning, mapping, and fleet management](#14-route-planning-mapping-and-fleet-management)
15. [Reports, evidence, and exception handling](#15-reports-evidence-and-exception-handling)
16. [Notifications and background processing](#16-notifications-and-background-processing)
17. [Analytics and operational metrics](#17-analytics-and-operational-metrics)
18. [Security, privacy, and access enforcement](#18-security-privacy-and-access-enforcement)
19. [Reliability, concurrency, and offline behavior](#19-reliability-concurrency-and-offline-behavior)
20. [Performance and quality targets](#20-performance-and-quality-targets)
21. [Environments, configuration, and deployment](#21-environments-configuration-and-deployment)
22. [Testing and acceptance criteria](#22-testing-and-acceptance-criteria)
23. [Observability, operations, and recovery](#23-observability-operations-and-recovery)
24. [Implementation roadmap](#24-implementation-roadmap)
25. [Risks, assumptions, and unresolved decisions](#25-risks-assumptions-and-unresolved-decisions)
26. [Glossary and maintenance](#26-glossary-and-maintenance)

## 1. Purpose and evidence

This document describes what we are building, what already runs, and how the complete system can be implemented. It is intended for developers, designers, project reviewers, testers, and future maintainers. It should support implementation planning, API and schema discussions, demonstrations, and handover.

### 1.1 Sources of truth

The current implementation was inspected directly. The primary project references are:

| Reference | What it establishes |
| --- | --- |
| `admin-portal/src/App.tsx` | Session gate, navigation, Overview links and "Not built yet" placeholders |
| `admin-portal/src/components.tsx` | Reusable UI components, tables, CSV download, and dialog behavior |
| `admin-portal/src/csv.ts` | CSV serialization (quoting, formula neutralization) |
| `admin-portal/src/styles.css` | Colors, typography, dimensions, and responsive rules |
| `admin-portal/package.json` and `package-lock.json` | Package scripts, requested dependency ranges, and resolved dependency versions |
| `admin-portal/README.md` | Windows setup, implemented interactions, and demo assumptions |
| `admin-portal/VALIDATION.md` | Previously recorded build, test, asset, and visual review results |
| `admin-portal/public/assets/README.md` | Figma SVG provenance and geometry |

The user-provided [Smart Waste Collection System Figma design](https://www.figma.com/design/dM570xMu2qJyM4H5cAoNGx/Smart-Waste-Collection-System-%E2%80%94-UI-UX?node-id=0-1) supplied the seven admin reference screens inspected during frontend implementation:

| Screen | Figma node |
| --- | --- |
| Admin / Overview | `1:812` |
| Admin / Reports | `1:917` |
| Admin / Collections | `1:991` |
| Admin / Routes | `1:1075` |
| Admin / Users | `1:1165` |
| Admin / Analytics | `1:1236` |
| Admin / Settings | `1:1333` |

No additional populated reference documents were found under `sources/` during this documentation pass. Synced project references and instructions are read-only and have not been changed.

### 1.2 Status vocabulary

- **Implemented:** Present in the inspected admin frontend source.
- **Demo behavior:** Implemented locally with fictional data and no server operation.
- **Proposed MVP:** A concrete design for the first shared, authenticated operational release.
- **Future extension:** Optional capability outside the initial operational release.
- **Open decision:** Requires stakeholder agreement or technical evaluation before becoming a committed requirement.

Requirements below describe the proposed complete product unless explicitly identified as implemented. This document does not create an implementation commitment for every future extension.

## 2. Product vision, goals, and boundaries

### 2.1 Problem

Waste collection requires coordination between residents, collection teams, vehicles, and administrators. Missed pickups, unclear schedules, unassigned complaints, route changes, and incomplete operational records make that coordination difficult. A shared system should make planned work visible, record what actually happened, and help staff act on exceptions.

### 2.2 Product vision

SmartWaste is a service management platform for municipal or organizational waste collection. Residents should be able to see service information and raise issues. Collectors should be able to execute assigned work and record outcomes. Administrators should be able to manage schedules, routes, assignments, people, reports, and service performance.

“Smart” initially means coordinated digital scheduling, operational visibility, and evidence-based planning. Physical fill-level sensors and automatic route optimization are optional later capabilities, not prerequisites for a useful system.

### 2.3 Goals

1. Provide one operational view of planned, active, completed, and exceptional collection work.
2. Give each service report an owner, status, history, and resolution outcome.
3. Make collection schedules and assignments consistent across users.
4. Support efficient route planning without making a map provider essential to basic operations.
5. Reduce manual duplication and ambiguous operational totals.
6. Separate resident, collector, and administrative access through server-enforced permissions.
7. Preserve usable workflows on desktop, tablet, and mobile screens.
8. Make changes traceable and prepare the system for reliable reporting.

### 2.4 Proposed operational MVP

The first operational release should include authentication, role and area scopes, service areas, waste categories, collection locations, schedule generation, dated pickup tasks, teams, vehicles, route runs, report handling, basic notification delivery, audit history, and metrics calculated from database records.

The existing admin design provides the starting interface. Resident and collector interfaces still require detailed design, implementation, and validation.

### 2.5 Outside the initial release

Billing, payment collection, payroll, procurement, automated vehicle control, legal enforcement, hazardous-waste compliance workflows, fleet maintenance management, guaranteed optimal routing, predictive fill-level models, and hardware procurement are not established requirements. They should not be implied by the current admin demo.

No specific municipality, budget, deployment vendor, fleet size, resident population, or service-level agreement has been confirmed.

## 3. Implementation status

### 3.1 What runs today

The current application is a React + TypeScript + Vite single-page admin portal located in `admin-portal/`. It uses React Router, ordinary CSS, bundled Inter fonts, and the original Figma SVG icons and map layers.

| Capability | Current behavior | Operational work still required |
| --- | --- | --- |
| Admin navigation | Seven routes with active navigation states | Authentication and protected routes |
| Overview | Sample metrics, bar chart, latest reports, attention links | Server-calculated totals and actionable queues |
| Reports | **Live (v1.6):** search, ward/status filters, verify with urgency, reject, collector assignment, close, history, photos, CSV | Evidence on closing, comments, reopening |
| Collections | **Not built yet** (demo schedules removed 14 Dec 2026) | Recurrence, task generation, conflict checks, and collector execution |
| Routes | **Live (v1.12):** waiting demand and clusters on Google Maps, generate an optimized route for a vehicle, review and publish, route map with stop progress and the vehicle, reorder, re-optimize, cancel, report problems, plan history; Vehicles panel; live vehicle tracking (v1.8) | Local OSRM server for road distances; driver screens in the mobile app |
| Optimize route | **Live (v1.12):** OR-Tools model in the backend (§14.2) | Own heuristic as a comparison, if the supervisor asks |
| Users | Add local staff record and edit role/status | Identity provisioning, invitations, authentication, scoped permissions |
| Analytics | **Not built yet** (sample metrics and chart removed 14 Dec 2026) | Metric definitions, aggregate queries, and time-zone handling |
| Settings | **Collection zones from the API** (zone map drawn from PostGIS boundaries, add zone, rename, redraw, (de)activate; overlap rejected by the server); the demo categories and preference toggles were removed 14 Dec 2026 | Street-map tiles (T10), real study-ward boundaries, persistent categories and preferences |
| CSV | Downloads filtered local rows; quotes fields and neutralizes formula prefixes | Server-side export authorization and large-export handling |
| Persistence | Backend API only (the browser `localStorage` demo store was removed 14 Dec 2026) | PostgreSQL, transactions, backups, and multi-user concurrency |
| Testing | Unit and browser suites | Backend, security, recovery, load, and broader browser/device coverage |

### 3.2 Current storage semantics

> **Removed 14 December 2026.** The admin portal no longer has a local demo store: `src/data.ts` and `src/api.ts` are deleted, and the old `smartwaste-demo-v1` key is cleared on sign-in. Every page reads the backend API or says "Not built yet". §3.2 and §3.3 are kept as a record of the original demo.

The repository exposes:

```ts
interface AdminRepository {
  load(): Promise<DemoData>;
  save(data: DemoData): Promise<void>;
}
```

The implementation loads and saves a whole JSON document using the local storage key `smartwaste-demo-v1`. New browsers start with seeded records. Valid saved records survive reloads. Malformed or structurally rejected saved JSON falls back to the seed. The current shape validation is partial; it is not a production validation schema.

If browser storage is unavailable, loading can fail and the UI offers a retry. Save errors produce feedback. There is no server request, shared database, sync service, real login, or cross-browser data sharing. Concurrent tabs may overwrite each other's whole-document changes.

### 3.3 Sample data facts

- Reports: `R-1042`, `R-1041`, and `R-1031`, covering missed pickup and overflowing bin examples.
- Collections: `S-001` through `S-003`, with reference date `2026-12-01`.
- Routes: `A-01` and `B-01`, associated with vehicles `V-02` and `V-03`.
- Users: one resident, one collector/team record, and one operations administrator.
- Initial configured service areas: Ward A and Ward B. Ward C also exists in the collection examples and is retained in filters.
- Overview: 124 scheduled stops, 98 completed, 12 open reports, and 8 active vehicles.
- Analytics: 87% completion, 32 reports resolved, and 8 exceptions for a fictional sample period.

These totals are independent Figma snapshots. They are not derived from the editable sample rows and do not change when those rows are edited. Displaying them as live operational figures would be incorrect.

## 4. Actors, roles, and permissions

### 4.1 Actors

| Actor | Responsibilities | Status |
| --- | --- | --- |
| Resident | Maintain own service location, see relevant schedules, submit and track own reports | Planned interface; sample account only today |
| Collector | View assigned route runs, record pickup outcomes, report obstacles | Planned interface; sample account only today |
| Administrator | Manage service operations, reports, schedules, assignments, users, settings, and analytics | Admin frontend implemented with demo actions |
| Operations supervisor | Review exceptions and assignments within delegated areas | Proposed permission profile, not a separate current role |
| Background worker | Generate tasks, deliver notifications, process exports and jobs | Proposed internal actor |
| Device/integration client | Submit telemetry or exchange external data under limited credentials | Optional future actor |

An individual collector user and a collection team must become separate entities. The current `Team 02` user record combines concepts for demonstration and should not become the production identity model.

### 4.2 Proposed permission matrix

All permissions also require the applicable organization, service-area, ownership, or assignment scope.

| Action | Resident | Collector | Administrator |
| --- | --- | --- | --- |
| View collection schedule | Own service locations | Assigned work and relevant service areas | Authorized areas |
| Submit report | For own/relevant service location | Operational exception for assigned work | On behalf of a resident or operations |
| View report details | Own reports | Assigned reports | Authorized area reports |
| Assign collector/team | No | No, unless delegated | Yes |
| Record pickup completion | No | Assigned task only | Correction with reason and audit |
| Resolve citizen report | No | Propose completion/evidence | Yes; delegation is an open policy decision |
| Create schedule or route | No | No | Yes |
| Assign vehicle/team | No | No | Yes |
| Manage users and roles | No | No | Explicit user-management permission |
| Change service configuration | No | No | Explicit settings permission |
| View operational analytics | Own service information only | Own assignments if enabled | Authorized aggregate scope |
| Export personal data | Own data through an approved workflow | No bulk resident export | Explicit export permission |
| View audit records | Own public report history only | Relevant operational history | Explicit audit permission |

### 4.3 Enforcement rules

Navigation visibility is a convenience. Every backend read and mutation must independently enforce permission and scope. A resident must not retrieve another resident's report by guessing its identifier. A collector must not complete a task merely because its UUID is known. An administrator with a ward-level assignment must not access another ward through an export or aggregate endpoint.

Production role management should prevent accidental removal of the final active administrator. Suspension should revoke active sessions and prevent new authentication. An administrator should not grant privileges beyond their own delegation authority.

The current “Role-based access” setting is a demo preference. The production system must not offer an ordinary setting that disables security enforcement globally. Map it to a safe policy configuration or remove the toggle during integration.

## 5. Functional requirements

### 5.1 Identity and user management

- **FR-ID-01:** Authenticate users and establish an expiring, revocable server-recognized session.
- **FR-ID-02:** Distinguish resident, collector, and administrator capabilities.
- **FR-ID-03:** Associate staff with explicit service-area scopes and team membership.
- **FR-ID-04:** Support staff invitation or provisioning without silently creating shared credentials.
- **FR-ID-05:** Suspend accounts and revoke sessions while preserving historical attribution.
- **FR-ID-06:** Record privileged role and scope changes in an audit trail.

### 5.2 Service configuration

- **FR-CFG-01:** Manage stable service-area identifiers, display names, and active state.
- **FR-CFG-02:** Manage waste categories and their handling constraints.
- **FR-CFG-03:** Define service time zone, collection windows, holidays, and effective dates.
- **FR-CFG-04:** Manage collection locations independently of resident accounts.
- **FR-CFG-05:** Deactivate referenced configuration rather than deleting operational history.

### 5.3 Scheduling and collections

- **FR-COL-01:** Create a recurring plan or a one-off collection schedule.
- **FR-COL-02:** Materialize dated pickup tasks with a collection location, category, service window, and responsible run/team.
- **FR-COL-03:** Filter work by date, area, category, team, and status.
- **FR-COL-04:** Prevent duplicate tasks and conflicting assignments.
- **FR-COL-05:** Record completed, missed, blocked, canceled, or exceptional outcomes with timestamps and reasons.
- **FR-COL-06:** Preserve task history when work is rescheduled or corrected.

### 5.4 Reports

- **FR-REP-01:** Capture an issue type, description, location, reporter, and optional evidence.
- **FR-REP-02:** Support review, assignment, progress updates, resolution, and reopening where policy permits.
- **FR-REP-03:** Keep an append-only history of significant state and ownership changes.
- **FR-REP-04:** Notify the reporter about meaningful, permitted changes.
- **FR-REP-05:** Keep internal staff notes separate from resident-visible messages.

### 5.5 Routes and fleet

- **FR-RTE-01:** Manage reusable route templates and dated route runs separately.
- **FR-RTE-02:** Order stops and assign a compatible vehicle and collection team.
- **FR-RTE-03:** Validate overlapping assignments and vehicle availability.
- **FR-RTE-04:** Track task outcomes and run progress without requiring live GPS.
- **FR-RTE-05:** Allow a reviewed route revision; optional optimization must produce a proposal before publishing changes. *(As built: only the first plan is a proposal; re-optimized revisions are published at once, per the proposal's stage 5. See §14.2.)*

### 5.6 Analytics and exports

- **FR-ANA-01:** Calculate metrics from documented task and report definitions.
- **FR-ANA-02:** Apply consistent period, time-zone, and area filters.
- **FR-ANA-03:** Distinguish completed, canceled, missed, and pending work in denominators.
- **FR-ANA-04:** Export only authorized records and record sensitive export activity.
- **FR-ANA-05:** Show freshness and empty-data states rather than substituting sample figures.

## 6. User journeys and business workflows

### 6.1 Resident reports a missed pickup — proposed

1. The resident signs in and selects a service location they are permitted to use.
2. The system shows the relevant schedule and any existing unresolved report for the same service event.
3. The resident chooses an issue type, adds a description, and optionally uploads a photo.
4. The backend validates ownership/scope, location, input limits, and upload permissions.
5. A report is created with a stable ID, human-readable reference, initial state, and history event.
6. An administrator reviews the report, links it to a pickup task if applicable, and assigns a team.
7. The collector performs recovery work or records why service cannot be completed.
8. An authorized staff member resolves the report with a resolution code and explanation.
9. A notification is queued after the transaction commits. The resident can see the public timeline.

A report is not automatically resolved simply because a related pickup task was completed. The connection may require review, especially where a location has several bins or repeated issues.

### 6.2 Administrator plans the collection day — proposed

1. Select a service date in the service area's time zone.
2. Review generated tasks, expected load, exceptions, and available teams/vehicles.
3. Group eligible tasks into route runs or apply a route template.
4. Validate capacity, waste compatibility, working windows, and assignment conflicts.
5. Review the ordered stops and estimated duration.
6. Publish the run. Assigned collectors receive the published revision.
7. Monitor completed tasks and exceptions throughout the day.
8. Reassign or reschedule unresolved work through explicit commands with a reason.
9. Close the run once all stops have terminal outcomes or an authorized exception has been recorded.

### 6.3 Collector executes a route — proposed

1. Sign in and load today's assigned published runs.
2. Confirm the run and see its ordered stop list, service notes, waste category, and time windows.
3. Start the run and mark arrival or begin the next task where appropriate.
4. Record a pickup outcome. Completion may include a note, photo, or measured weight where the organization requires it.
5. For a blocked pickup, choose an exception reason and record necessary evidence.
6. Continue through the run and synchronize any queued updates when connectivity returns.
7. Finish the run. Pending or conflicting tasks remain visible for supervisor review.

GPS is optional for this flow. Manual task updates remain necessary because location alone does not prove that waste was collected.

### 6.4 Administrator manages a report — implemented demo

1. Open Reports and optionally filter by search text, ward, or status.
2. Select the report ID; the first visible report is the default selection.
3. Choose Assign collector, select a sample team, and save.
4. The report becomes In progress and the local assignment is updated.
5. Choose Mark resolved. Resolved reports disable the assignment/resolution actions.
6. Changes persist in this browser. There is no collector notification or server-side history.

### 6.5 Administrator edits schedules and staff — implemented demo

Collections supports creating/editing a record with area, waste type, team, date, and status. Users supports creating a local staff record and editing role/status. Neither action creates a real operational task or usable login account. Human-readable identifiers are generated locally and are unsuitable for concurrent production writers.

### 6.6 Exception paths required for the operational release

| Situation | Required behavior |
| --- | --- |
| Vehicle unavailable before dispatch | Block publication or require replacement; record reason |
| Vehicle fails during run | Preserve completed tasks; reassign remaining tasks through a new revision |
| Collector loses connectivity | Show last sync time and pending updates; reconcile safely on reconnect |
| Resident submits likely duplicate | Suggest existing report or let staff link records; do not silently discard evidence |
| Location is inaccessible | Record exception and reason; keep follow-up work visible |
| Schedule changes after publication | Create an auditable revision and notify affected staff/residents as appropriate |
| Two administrators edit the same resource | Reject a stale update with conflict details instead of overwriting |
| Notification delivery fails | Keep operational transaction committed; retry delivery separately |
| Metrics have no eligible records | Return counts of zero and a null/undefined rate with an explicit empty state |

## 7. Domain concepts and state transitions

### 7.1 Core distinctions

- A **service area** is an operational geographic scope, such as a ward.
- A **collection location** is a place where collection occurs. It may serve one household, an apartment building, or a public bin.
- A **schedule plan** expresses intended recurrence and service rules.
- A **pickup task** is one dated unit of work at one location for one service category.
- A **route template** is a reusable ordered plan.
- A **route run** is an execution of a route for a particular date/window, team, and vehicle.
- A **report** is a service issue or complaint; it may reference a task but is not the task itself.
- A **team** groups individual staff users; a vehicle is a separate physical resource.

### 7.2 Proposed report lifecycle

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> InProgress: assign and accept work
    InProgress --> Resolved: authorized resolution
    Resolved --> Open: authorized reopen with reason
    Open --> Rejected: reviewed invalid or out-of-scope report
    Open --> Duplicate: link to primary report
    InProgress --> Open: unassign and return to review
```

> **Built (v1.5):** the implementation follows the proposal's wording instead of this diagram: `SUBMITTED → VERIFIED → ASSIGNED → CLOSED`, with `REJECTED` from SUBMITTED or VERIFIED. Duplicate linking and reopening are not built.

The current demo only supports Open, In progress, and Resolved. Rejected, Duplicate, and reopening are proposed additions. Store API states as stable codes such as `in_progress`; translate them into display labels.

Resolution requires an actor, server timestamp, resolution code, and public explanation. Rejection and duplicate linking require a reason. Exact reopening permissions and time limits are open policy decisions.

### 7.3 Proposed pickup task lifecycle

```mermaid
stateDiagram-v2
    [*] --> Scheduled
    Scheduled --> InProgress: start assigned task
    InProgress --> Completed: record successful pickup
    Scheduled --> Missed: reviewed service window expiry
    InProgress --> Missed: unsuccessful service outcome
    Scheduled --> Canceled: authorized cancellation
    InProgress --> Canceled: authorized cancellation with reason
```

Delay and blockage should be recorded as exception events with reason codes and optional follow-up tasks. They need not become an unlimited set of ambiguous statuses. The current UI has a Delayed option; integration must deliberately map it to the agreed production model.

The system must not silently turn every overdue task into Missed without the agreed operational rule. A worker can flag overdue tasks for review before a terminal outcome is applied.

### 7.4 Proposed route run lifecycle

`draft → published → active → completed`, with explicit cancellation where allowed. A published run has a revision number. Editing a published assignment or stop order creates a new revision. Active runs require a controlled reassignment flow rather than unrestricted editing.

### 7.5 State invariants

1. A completed task has a completion timestamp and attributable actor.
2. A canceled task has a cancellation reason and is excluded from eligible-work denominators.
3. A report cannot be resolved by a user without permission for its area.
4. A route run cannot be completed while stops lack outcomes unless an authorized closure rule records each unresolved exception.
5. A published run references active, compatible resources.
6. A suspended user cannot start new authenticated work.
7. Editing a label must not change entity identity or historical relationships.
8. Corrections append history and preserve original events; they do not silently erase the previous outcome.

## 8. System architecture

### 8.1 Current architecture

```mermaid
flowchart LR
    User[Administrator using browser] --> SPA[React admin portal]
    SPA --> Router[React Router pages]
    Router --> Repository[AdminRepository adapter]
    Repository --> Storage[Browser local storage]
    SPA --> Assets[Local Inter fonts and Figma SVGs]
```

Vite provides the development server and production build. The production artifact is static HTML, JavaScript, CSS, fonts, and SVGs. Browser history routing requires a hosting fallback to `index.html`. There is no backend layer in this diagram because none exists today.

### 8.2 Proposed operational architecture

Use a modular backend application with PostgreSQL and a background worker as the initial deployment baseline. Keep business modules separate in code while sharing a transactional database. This avoids introducing independent services before real scale, organizational boundaries, or failure-isolation requirements justify them.

The backend framework, ORM, authentication provider, hosting platform, object storage provider, and job infrastructure remain open decisions. A TypeScript HTTP API would align with existing frontend types, but it has not been selected or installed.

```mermaid
flowchart TB
    Admin[Admin web portal] --> Edge[HTTPS entry point]
    Resident[Resident interface - planned] --> Edge
    Collector[Collector interface - planned] --> Edge
    Edge --> API[Authenticated API and authorization]
    API --> Identity[Identity and access module]
    API --> Operations[Collections routes reports and fleet modules]
    API --> Insights[Analytics and export module]
    API --> DB[(PostgreSQL)]
    Operations --> DB
    Identity --> DB
    Insights --> DB
    API --> Objects[Private object storage]
    DB --> Worker[Worker consuming durable jobs and outbox]
    Worker --> Providers[Notification and optional map providers]
    Worker --> DB
```

### 8.3 Architectural boundaries

| Boundary | Responsibility |
| --- | --- |
| Browser | Interaction, display, local validation, permitted caching; never authoritative authorization |
| API | Authentication context, scope checks, input validation, domain commands, response contracts |
| Domain modules | State transitions, assignment rules, schedule generation rules, metric definitions |
| PostgreSQL | Durable records, relationships, uniqueness, transaction integrity, audit/outbox persistence |
| Worker | Retryable scheduled/background jobs after durable commit |
| Private object storage | Uploaded evidence and generated exports with controlled access |
| External provider | Optional delivery, geocoding, navigation, or optimization capability behind an adapter |

### 8.4 Trust boundaries

All browser input, uploaded content, device telemetry, and third-party callbacks are untrusted. Identity and area scope come from the authenticated server context, never from an unchecked `userId`, `role`, or `organizationId` in a request body. Providers must not receive more resident or staff data than their purpose requires.

## 9. Frontend design and implementation

### 9.1 Existing stack

The source uses React, TypeScript, React Router, Vite, CSS, locally bundled Inter, Vitest, and Playwright. The inspected resolved installation records React 19.3.1, React Router 7.18.7, TypeScript 5.9.3, Vite 8.4.0, Vitest 5.1.2, and Playwright 1.65.1. These are a repository snapshot, not a claim about the latest available versions. Use the lockfile for exact reproducibility.

### 9.2 Page responsibilities

| Browser route | Responsibility | Future data boundary |
| --- | --- | --- |
| `/` | Network overview and attention queues | Dashboard summary and recent reports |
| `/reports` | Citizen issue review and ownership | Report list, detail, assignment, resolution/history |
| `/collections` | Service-date planning and task monitoring | Plans, tasks, service calendar, outcomes |
| `/routes` | Run planning and resource assignment | Templates, runs, stops, vehicles, teams |
| `/users` | Account administration | Users, invitations, memberships, roles/scopes |
| `/analytics` | Operational performance | Defined aggregate queries and exports |
| `/settings` | Service configuration | Areas, categories, preferences, safe policy configuration |

### 9.3 Visual system

| Token or layout feature | Reference value |
| --- | --- |
| Primary green | `#176b47` |
| Main text | `#142d23` |
| Secondary text | `#50675c` |
| Canvas | `#f4f7f3` |
| Active navigation / soft surface | `#e2f1e5` |
| Border | `#dce6de` |
| Secondary chart bars | `#a6ccb5` |
| Font | Inter, local weights 400, 600, 700 |
| Desktop reference | 1440 × 900 |
| Desktop sidebar | 250px |
| Main desktop left offset | 290px |
| Main heading | 34px |
| Card radius | 16px |
| Navigation icon geometry | 24 × 24 |
| Mobile navigation threshold | Below 700px |

Cards wrap as available width decreases. Tables retain readable columns and scroll within a labeled region. The schematic map preserves original layer geometry; narrow cards crop its viewport. Resident and collector screens should reuse this visual language while optimizing for their different tasks.

### 9.4 Shared components

Existing components include `Button`, `Card`, `Stats`, `DataTable`, `Chart`, `RouteMap`, and `FormDialog`. The dialog provides labels, required-input checks, keyboard focus wrapping, Escape cancellation, and focus restoration. The sidebar uses semantic links with current-page identification. The app includes a skip link and notifications through a status region.

The static chart has a text alternative. The route map is explicitly labeled illustrative. These implementations establish an accessibility baseline but do not replace broader assistive-technology testing.

### 9.5 State management and integration changes

The demo uses React state for the loaded data, current selection, filters, dialogs, draft settings, saving state, and feedback. It does not use a server-state cache library.

During API integration:

1. Replace whole-document saves with resource-specific repository methods.
2. Define typed request/response DTOs and explicit model mapping.
3. Give lists separate loading, empty, stale, error, and retry states.
4. Preserve filters in URL query parameters where useful for sharing and browser navigation.
5. Add server pagination and stable sorting for growing datasets.
6. Refresh/invalidate affected records, detail views, and aggregates after mutations.
7. Handle authentication expiry and unauthorized responses centrally.
8. Prevent double submission and show actionable conflict feedback.
9. Keep demo mode visibly distinct from an authenticated environment.

No frontend environment variables are required today. Future client configuration may contain a public API origin, but must never contain database passwords, signing keys, provider secrets, or privileged tokens.

## 10. Proposed backend modules

| Module | Owns | Important rule |
| --- | --- | --- |
| Identity and access | Accounts, sessions, role assignments, area scopes | Every request is evaluated against current permissions |
| Service configuration | Areas, categories, operational calendar, locations | Referenced IDs remain stable when names change |
| Workforce and fleet | Teams, memberships, vehicles, availability | Team membership and vehicle availability are effective-dated |
| Scheduling | Plans, recurrence, exceptions, generated task occurrences | Repeated generation is idempotent |
| Collection execution | Pickup task outcomes and evidence | Only assigned/authorized actors can update work |
| Route management | Templates, runs, ordered stops, assignments, revisions | Published changes are versioned and validated |
| Reports | Citizen issues, ownership, comments, resolution, report history | Internal and public information are separated |
| Notifications | Preferences, templates, outbox jobs, delivery attempts | Delivery failure does not roll back operational changes |
| Analytics and export | Metric definitions, aggregates, export jobs | The same filters and authorization apply to exports |
| Audit and operations | Privileged activity, job monitoring, operational events | Sensitive payloads and secrets are not dumped into logs |

Within a module, separate transport validation, application commands, domain rules, and database access. Share small infrastructure abstractions rather than exposing unrestricted table writes across all modules.

## 11. Data model and database design

### 11.1 Existing frontend model versus production model

| Demo model | Current fields | Proposed evolution |
| --- | --- | --- |
| `Report` | id, issue, area, date, status, team | Relational report, author, location, assignment, full timestamps/history |
| `Collection` | id, area, waste, team, status, date | Separate recurring plan from dated pickup task and execution outcome |
| `WasteRoute` | id, area, stops, completed, vehicle, team, status, optimized | Template, dated run, ordered stops, revisions and resource IDs |
| `User` | id, name, role, area, status | Identity, contact data, account state, scoped role assignments, memberships |
| `Settings` | areas array, categories string, reminders, access | Normalized areas/categories, user preferences, and enforced policy |

### 11.2 Database conventions — proposed

- Use PostgreSQL UUID primary keys and separate human-readable references such as `R-1042` where useful.
- Use foreign keys instead of matching names like `Ward A` or `Team 02`.
- Store event timestamps in UTC using timezone-aware database types. Store service dates as dates plus an explicit service-area time zone.
- Use `Asia/Kathmandu` as a provisional service time zone for examples only; the actual operating jurisdiction is unconfirmed.
- Store operational status codes as constrained values and translate display labels in the UI.
- Include `created_at`, `updated_at`, and a version counter for mutable resources.
- Keep operational history through deactivation and audit events. Define privacy deletion separately.
- Keep latitude/longitude numeric bounds validated. PostGIS is optional if polygon queries or spatial indexing become required.
- A proposed `organization_id` provides an ownership boundary. Start with one organization unless multi-organization hosting is explicitly needed.

The presence of an organization ID does not by itself make a system safe for multiple tenants. Tenant isolation needs systematic query enforcement, tests, administration boundaries, and a deployment decision.

### 11.3 Identity and configuration entities

| Entity | Key fields | Relationships and constraints |
| --- | --- | --- |
| `organizations` | id, name, time_zone, active | Owns operational configuration and records |
| `users` | id, organization_id, display_name, normalized_email, phone, identity_subject, status | Unique identity binding; contact uniqueness rules agreed per organization |
| `role_assignments` | id, user_id, role_code, scope_kind, scope_id, effective_from, effective_until | Scope is validated; avoid ambiguous null meaning both no access and all access |
| `sessions` | id, user_id, token_hash/reference, expires_at, revoked_at | Use when sessions are managed locally rather than wholly by an identity provider |
| `service_areas` | id, organization_id, name, code, time_zone, boundary_reference, active | Unique area code per organization |
| `waste_categories` | id, organization_id, code, name, handling_notes, active | Stable category codes; do not store all categories in one comma-separated field |
| `zones` | id, organization_id, service_area_id, code, name, boundary (PostGIS MultiPolygon, SRID 4326), active, version | **Built (v1.3).** Collection zones inside a ward; active zones must not overlap; unique code per organization |
| `collection_locations` | id, service_area_id, zone_id, resident_id, label, address, location (PostGIS Point, SRID 4326), active, version | **Built (v1.3).** Zone found from the point; re-assigned when zones are redrawn; one active home location per resident. `access_notes` not added yet |
| `resident_locations` | user_id, location_id, relationship, verified_at, active | Deferred: for now `collection_locations.resident_id` links a resident to one home location. Add this table if residents must share a location |
| `service_calendar_exceptions` | id, area_id, service_date, category_id, rule, reason | Handles holidays and exceptional service adjustments |

### 11.4 Workforce, fleet, and route entities

| Entity | Key fields | Relationships and constraints |
| --- | --- | --- |
| `teams` | id, organization_id, code, name, active | Team is not a login identity |
| `team_memberships` | team_id, user_id, starts_at, ends_at, membership_role | Effective-dated membership; member must have staff permissions |
| `vehicles` | id, organization_id, code, registration_reference, capacity_kg, status | Unique vehicle code; capacity unit is explicit and optional until measured |
| `vehicle_category_capabilities` | vehicle_id, category_id | Supported waste categories |
| `resource_unavailability` | id, resource_kind, resource_id, starts_at, ends_at, reason | Prevent assignment to unavailable teams/vehicles |
| `route_templates` | id, organization_id, code, name, area_id, active, version | Reusable route definition |
| `route_template_stops` | id, template_id, location_id, sequence_number, expected_service_minutes | Unique sequence per template |
| `route_runs` | id, template_id nullable, service_date, starts_at, ends_at, team_id, vehicle_id, status, revision, version | Date-specific execution; validated assignment windows |
| `route_run_stops` | id, run_id, pickup_task_id, sequence_number, planned_arrival_at | Unique sequence per run; a task has at most one active published assignment |

### 11.5 Scheduling and execution entities

| Entity | Key fields | Relationships and constraints |
| --- | --- | --- |
| `schedule_plans` | id, area_id, category_id, recurrence_rule, effective_from, effective_until, local_window_start, local_window_end, active, version | Recurrence interpreted in area time zone |
| `schedule_plan_locations` | plan_id, location_id | Declares covered locations explicitly or through a versioned selection rule |
| `pickup_tasks` | id, reference, plan_id nullable, location_id, category_id, service_date, occurrence_key, planned_window_start, planned_window_end, status, completed_at, completed_by, version | Unique plan/location/occurrence key prevents duplicate generation |
| `pickup_events` | id, task_id, event_type, actor_id, occurred_at, received_at, reason_code, note, client_event_id | Append-only operational history; unique client event ID supports retry safety |
| `task_followups` | id, original_task_id, followup_task_id, reason | Rescheduling/recovery preserves a link to original work |

Recurrence may create more than one service event for the same location/category/day. Therefore uniqueness must include a stable occurrence or service-window key, not only a calendar date. For one-off tasks, use a distinct request/idempotency key rather than assuming a nullable plan participates in uniqueness as intended.

### 11.6 Reports and supporting entities

| Entity | Key fields | Relationships and constraints |
| --- | --- | --- |
| `reports` | id, reference, organization_id, area_id, location_id, reporter_id, issue_code, description, related_task_id, assigned_team_id, status, priority_code, resolved_at, resolution_code, public_resolution, version | Scope and location consistency validated in transaction |
| `report_events` | id, report_id, actor_id, event_type, previous_state, next_state, public_message, internal_note, created_at | Public and internal fields have different read permissions |
| `report_links` | primary_report_id, related_report_id, relation_type | Prevent self-links and duplicate-link cycles |
| `attachments` | id, organization_id, owner_kind, owner_id, storage_key, mime_type, size_bytes, checksum, scan_status, created_by | Private by default; application validates owner references and scope |
| `notification_preferences` | user_id, channel, event_type, enabled | Validated against required operational communication policy |
| `notification_outbox` | id, event_id, recipient_id, channel, template_code, payload_reference, state, attempts, next_attempt_at | Unique delivery key avoids duplicate sends |
| `audit_events` | id, organization_id, actor_id, action, entity_type, entity_id, safe_change_summary, request_id, occurred_at | Append-only; avoids secrets and unnecessary personal data |
| `idempotency_records` | scope, key, request_hash, response_reference, expires_at | Reuse with changed payload returns conflict |
| `export_jobs` | id, requested_by, filters, state, storage_key, expires_at, created_at | Authorization checked at request and download time |

Polymorphic references such as attachment owners require deliberate application checks or separate linking tables because a simple owner-kind/owner-ID pair is not a conventional foreign key to multiple tables.

### 11.7 Core relationship diagram

```mermaid
erDiagram
    ORGANIZATION ||--o{ USER : contains
    ORGANIZATION ||--o{ SERVICE_AREA : operates
    SERVICE_AREA ||--o{ COLLECTION_LOCATION : contains
    USER ||--o{ RESIDENT_LOCATION : uses
    COLLECTION_LOCATION ||--o{ RESIDENT_LOCATION : serves
    TEAM ||--o{ TEAM_MEMBERSHIP : contains
    USER ||--o{ TEAM_MEMBERSHIP : joins
    SCHEDULE_PLAN ||--o{ PICKUP_TASK : generates
    COLLECTION_LOCATION ||--o{ PICKUP_TASK : receives
    WASTE_CATEGORY ||--o{ PICKUP_TASK : classifies
    ROUTE_TEMPLATE ||--o{ ROUTE_RUN : instantiates
    TEAM ||--o{ ROUTE_RUN : executes
    VEHICLE ||--o{ ROUTE_RUN : carries
    ROUTE_RUN ||--o{ ROUTE_RUN_STOP : orders
    PICKUP_TASK ||--o{ ROUTE_RUN_STOP : assigned_through
    PICKUP_TASK ||--o{ PICKUP_EVENT : records
    USER ||--o{ REPORT : submits
    COLLECTION_LOCATION ||--o{ REPORT : concerns
    REPORT ||--o{ REPORT_EVENT : records
```

Some relationships become optional during draft preparation, such as an unassigned run's vehicle/team or a manually created task's schedule plan. The diagram describes core relationships, not every nullability rule or table.

### 11.8 Index and constraint plan

Start with indexes supporting observed list/detail queries:

- Reports: organization/area/status/created timestamp/ID; reporter/created timestamp/ID; assigned team/status.
- Tasks: area through an appropriate join or consistent area snapshot, service date/status; location/service date; unique occurrence key.
- Runs: organization/service date/status; team/time window; vehicle/time window.
- Stops: unique run/sequence; task lookup and active-assignment enforcement.
- Events: entity ID/created timestamp/ID for ordered history retrieval.
- Notifications/jobs: state/next-attempt timestamp for worker polling.
- Users: organization/normalized identity or contact fields according to account policy.

Use database constraints where possible and transactional validation where cross-row rules require it. Resource time-window overlaps need a concurrency-safe strategy, such as interval exclusion constraints or locked allocation records. A preflight availability check by itself is insufficient.

## 12. API design

### 12.1 Contract conventions — proposed

- Base path: `/api/v1`.
- JSON for standard requests/responses; binary uploads through a controlled attachment flow.
- Opaque UUIDs in API resource paths. Human references remain display/search fields.
- ISO 8601 UTC timestamps and `YYYY-MM-DD` service dates, with service time zone returned where relevant.
- Stable status codes such as `scheduled`, `in_progress`, `completed`, `open`, and `resolved`.
- Server-generated IDs, actor attribution, and timestamps.
- Cursor pagination with a bounded page size; provisional default 25 and maximum 100.
- Stable sorting with an ID tie-breaker. Whitelist allowed sort fields.
- Version checks for mutable records and idempotency keys for retryable create/command requests.
- Separate endpoint DTOs from database rows. Do not expose internal notes, password material, or storage keys by default.

### 12.2 Proposed endpoint catalog

| Method and path | Purpose | Primary authorization |
| --- | --- | --- |
| `POST /auth/login` | Local-auth session establishment, only if local auth is chosen | Public, rate limited |
| `POST /auth/logout` | Revoke current session | Authenticated user |
| `GET /me` | Identity, roles, scopes, and safe preferences | Authenticated user |
| `GET /dashboard` | Operational summary with freshness/filters | Scoped administrator |
| `GET /service-areas` | Permitted areas | Scoped authenticated user |
| `POST /service-areas` | Create area | Configuration administrator |
| `PATCH /service-areas/{id}` | Update/deactivate area | Configuration administrator |
| `GET /waste-categories` | Valid active categories | Scoped authenticated user |
| `POST /collection-locations` | Create location | Authorized staff or approved resident flow |
| `GET /schedule-plans` | List plans | Scoped administrator |
| `POST /schedule-plans` | Create recurring or one-off plan | Scoped administrator |
| `PATCH /schedule-plans/{id}` | Change future effective plan | Scoped administrator |
| `GET /pickup-tasks` | List permitted dated work | Owner/assigned collector/scoped administrator |
| `POST /pickup-tasks/{id}/start` | Start task | Assigned collector or delegated staff |
| `POST /pickup-tasks/{id}/complete` | Complete task with evidence | Assigned collector or audited correction authority |
| `POST /pickup-tasks/{id}/exceptions` | Record blocked/delayed/failed outcome | Assigned collector or staff |
| `POST /pickup-tasks/{id}/reschedule` | Create linked recovery work | Scoped administrator |
| `GET /route-templates` | Reusable routes | Scoped staff |
| `POST /route-runs` | Create dated run | Scoped administrator |
| `GET /route-runs/{id}` | Run and ordered stops | Assigned/scoped staff |
| `POST /route-runs/{id}/assignments` | Validate and change team/vehicle | Scoped administrator |
| `POST /route-runs/{id}/publish` | Publish validated revision | Scoped administrator |
| `POST /route-runs/{id}/optimization-jobs` | Request planning proposal | Scoped administrator |
| `GET /reports` | List permitted reports | Owner/assigned/scoped staff |
| `POST /reports` | Submit report | Resident or authorized staff |
| `GET /reports/{id}` | Detail and permitted history | Owner/assigned/scoped staff |
| `POST /reports/{id}/assignments` | Assign team | Scoped administrator |
| `POST /reports/{id}/resolve` | Resolve with explanation | Scoped resolution authority |
| `POST /reports/{id}/reopen` | Reopen with reason | According to agreed policy |
| `GET /teams` and `GET /vehicles` | Available resources | Scoped staff |
| `GET /users` | Staff/resident account administration | User-management permission |
| `POST /staff-invitations` | Provision staff access | User-management permission |
| `PATCH /users/{id}/access` | Change role/scope/state | Delegated access-management permission |
| `GET /settings` and `PATCH /settings` | Organization configuration | Scoped settings permission |
| `GET /analytics/collections` | Defined aggregates | Scoped analytics permission |
| `POST /exports` | Start authorized CSV generation | Explicit export permission |
| `GET /exports/{id}` | Job state and authorized download | Requester or permitted administrator |
| `POST /attachments/upload-requests` | Create short-lived upload permission | Authorized owner/action |
| `POST /attachments/{id}/finalize` | Verify uploaded object metadata | Authorized uploader |

Password reset, email verification, invitation acceptance, session refresh, resource administration mutations, and worker-only routes require final contracts once identity and infrastructure are selected. This catalog defines domain coverage, not an implemented OpenAPI specification.

### 12.3 List request and response example

```http
GET /api/v1/reports?areaId=7f3a84c5-5162-44a4-a6c7-e87f033cc5b0&status=open&limit=25
```

```json
{
  "data": [
    {
      "id": "a0a8b7a9-1b5a-4e98-a292-3e5fc70115ce",
      "reference": "R-1041",
      "issueCode": "overflowing_bin",
      "area": { "id": "7f3a84c5-5162-44a4-a6c7-e87f033cc5b0", "name": "Ward B" },
      "status": "open",
      "assignedTeam": null,
      "createdAt": "2026-11-29T04:15:00Z",
      "version": 1
    }
  ],
  "page": { "nextCursor": null, "hasMore": false },
  "meta": { "requestId": "req-example-001" }
}
```

Identifiers and times in examples are illustrative. The server validates area scope even if the client supplies a valid area UUID.

### 12.4 Resolution command and concurrency example

```http
POST /api/v1/reports/a0a8b7a9-1b5a-4e98-a292-3e5fc70115ce/resolve
Content-Type: application/json
Idempotency-Key: 5badcc66-925f-43f7-8fc1-e76c302a6455
```

```json
{
  "expectedVersion": 4,
  "resolutionCode": "recovery_pickup_completed",
  "publicMessage": "The reported bin has been collected.",
  "relatedTaskId": "efb51acd-38c9-4b7c-9952-b6c1960ae10f"
}
```

The server authenticates the actor, checks scope and transition rules, compares the resource version, validates the linked task, then atomically updates the report, appends history/audit information, and queues an outbox event. It returns the updated report. The frontend must not send an authoritative `resolvedBy` identity or server timestamp.

### 12.5 Error contract

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "This report changed after you opened it. Refresh and review the latest version.",
    "requestId": "req-example-002",
    "details": { "currentVersion": 5 }
  }
}
```

| HTTP status | Meaning |
| --- | --- |
| 400 | Malformed request, unsupported filter, or invalid cursor |
| 401 | Missing, expired, or invalid authentication |
| 403 | Authenticated actor lacks permission where disclosure is safe |
| 404 | Resource absent or intentionally undisclosed outside permitted scope |
| 409 | Version, assignment, transition, or idempotency conflict |
| 413 | Upload exceeds allowed size |
| 422 | Well-formed request violates field/domain validation |
| 429 | Request limit exceeded; provide a retry policy |
| 503 | Temporary dependency/service unavailability |

Do not return stack traces or sensitive database/provider details to clients. Validation errors should identify safe field names and actionable messages.

## 13. Scheduling and collection execution

### 13.1 Schedule generation

A schedule plan includes service area, covered locations, waste category, effective date range, recurrence, local service window, and calendar exceptions. A worker generates upcoming task occurrences within a bounded planning horizon. A proposed initial horizon is 14 days; this is configurable and must be confirmed against actual planning practice.

Generation must be repeatable: running a job twice must not duplicate tasks. Use a deterministic occurrence key and database uniqueness. Record job progress so interrupted generation can resume. If a plan changes, regenerate only eligible future unstarted work and preserve published/active work unless an explicit revision command authorizes changes.

### 13.2 Service windows and dates

The service date is the local operational date, not the UTC calendar date of task creation. Convert service-window boundaries using the configured IANA time zone. Avoid interpreting locale-formatted strings such as `12/01/2026` in APIs. Store and exchange the canonical date `2026-12-01`.

### 13.3 Dispatch validation

Before publishing a run, validate that tasks are eligible, locations are active, task categories match vehicle capability, team/vehicle windows are available, staff are active, and no task has another active published assignment. Unknown estimated load must be shown as unknown; do not treat missing weight as zero to claim capacity compliance.

### 13.4 Recording outcomes

For each mutation, record who performed it, what changed, when the device claims it occurred, when the server received it, and which assignment/revision authorized the action. The server decides the accepted outcome. Device times are useful evidence but cannot override server ordering or bypass stale-state checks.

### 13.5 Corrections and recovery

Completing the wrong task or reporting the wrong outcome requires a correction command with a reason and appropriate authority. Preserve the original event and record the correction. Recovery pickup should create a linked task or explicit reopened work event under agreed rules; it should not erase the first failed service attempt.

## 14. Route planning, mapping, and fleet management

### 14.1 Current map

*(Updated 14 December 2026.)* The Routes page draws on Google Maps: waiting requests coloured by priority, households, clusters, depots, open road blockages, the planned path, numbered stops coloured by status, and the vehicle's latest position. The schematic SVG map was removed.

### 14.2 Proposed route planning baseline

Start with manually reviewable ordered stops and reusable templates. Keep a list-first planning flow usable if geocoding or maps fail. Store validated location coordinates when available and flag uncertain addresses for review.

Optional optimization can later use a travel-time matrix and a constrained vehicle-routing model. Inputs include depot/start/end, stops, service times, time windows, vehicle capacities/capabilities, team working windows, and operational restrictions.

Optimization output must include a proposed stop order, estimated travel/service duration, unscheduled tasks, violated or relaxed constraints, assumptions, and a run revision reference. An administrator reviews and publishes the proposal. “Optimization completed” must not mean every task was feasibly scheduled.

**As built (14 December 2026), following proposal §5.3.3** (details in `backend/README.md`, "Route planning"):

- *Stage 3:* verified requests (and optionally the ward's households) are grouped by a priority-seeded radius rule (75 m default); a group's demand is the sum of its members and its priority the highest.
- *Stage 4:* Google OR-Tools orders the groups from the vehicle's fresh GPS position (≤ 30 min old) or its depot, within the vehicle's capacity and the shift, with a priority-weighted cost on arrival times and a drop penalty per group. Distances come from OSRM when `OSRM_URL` is set, otherwise from an estimate (straight line × 1.4 at 15 km/h). Groups that do not fit are listed with the reason.
- *Stage 5:* a new high-priority request (score ≥ 50), a road blockage, a vehicle breakdown (handover to the nearest available vehicle), a delay (reported, or GPS shows the next stop more than 15 minutes late) or 90 % load (unload at the depot first) re-plans the pending stops; done stops stay fixed. Each re-plan is a stored revision with its reason.
- **Conflict with FR-RTE-05, resolved in favour of the proposal:** the first plan is a proposal that staff publish, but re-optimized revisions go to the driver straight away, because the proposal's stage 5 provides "the revised route" to the driver. Staff can see each revision and reorder or cancel.
- The data model is simpler than §11.4: `vehicles`, `routes` (one dated run per vehicle, no templates or teams), `route_revisions`, `route_stops`, `route_stop_items` (the reports and households a stop collects), `route_incidents`.

### 14.3 Assignment rules

- A vehicle cannot be allocated to overlapping active runs unless the model explicitly supports non-overlapping windows.
- A team cannot execute two simultaneous runs.
- A run cannot include incompatible waste categories without a supported segregation policy.
- Reassigning remaining tasks must preserve original completed stop outcomes.
- Availability checks and publication must be atomic against concurrent administrators.

### 14.4 Optional live tracking

If tracking is later approved, use authenticated device/staff sessions, bounded update frequency, validated coordinates and timestamps, and an explicit retention/access policy. Show freshness and stale status. Missing telemetry should not mark a pickup complete or imply a vehicle is offline permanently.

A staff location trail can be sensitive. Collect it only for an agreed operational purpose and scope; resident views should receive a suitably limited service estimate rather than unrestricted staff history.

### 14.5 Optional sensor integration

Physical bins, devices, and telemetry need separate entities: `bins`, `devices`, `device_credentials`, and `telemetry_readings`. Validate device identity, event IDs, sequence numbers, timestamp bounds, units, and plausible fill-level ranges. Deduplicate replayed events and flag stale sensors. A threshold crossing should create an operational signal for review, not silently rewrite a published route.

No sensor protocol, hardware, MQTT broker, firmware, or telemetry ingestion service is currently implemented or selected.

## 15. Reports, evidence, and exception handling

### 15.1 Report structure

A report should include a stable reference, issue type, description, collection location/area, reporter, creation timestamp, priority, optional related task, assignment, current state, and permitted history. Issue type is a controlled category; description is free text with length limits and safe rendering.

Priority should be based on an agreed operational policy. The current design does not establish emergency response behavior or hazardous-waste escalation rules.

### 15.2 Evidence upload flow

1. An authenticated client requests upload permission for an entity/action it is authorized to use.
2. The API returns an opaque attachment ID and short-lived upload instructions.
3. The client uploads to a private object location with size/type constraints.
4. The client finalizes the attachment; the server verifies object existence, metadata, checksum where applicable, and scan state.
5. Authorized reads receive short-lived download access. Quarantined or unverified files remain unavailable.

For an initial photo-only policy, a provisional 5 MB/file limit and a small per-report attachment count are design starting points, not existing limits. Exact formats, image processing, malware scanning, metadata removal, retention, and evidence requirements remain decisions to confirm.

### 15.3 Duplicate and abuse handling

Suggest possible duplicates by location, issue type, and recent time window. Human review should confirm linkage. Rate-limit repeated submissions, retain legitimate reporter messages, and provide a clear outcome for rejected or out-of-scope reports. Abuse handling must not expose private reports from other residents.

### 15.4 Public versus internal information

Resident-visible history may show receipt, assignment/progress, and resolution explanation. Internal notes may include operational details and must use separately permissioned fields/endpoints. Hiding an internal field in React while returning it to the resident API response is insufficient.

## 16. Notifications and background processing

### 16.1 Proposed events

Collection reminders, published schedule changes, report receipt, report resolution, collector assignments, vehicle replacement, failed scheduled jobs, and export readiness are useful event candidates. The initial delivery channel and which events are mandatory remain open decisions.

### 16.2 Transactional outbox

```mermaid
sequenceDiagram
    participant UI as Admin portal
    participant API as Backend API
    participant DB as PostgreSQL
    participant Worker as Notification worker
    participant Provider as Delivery provider
    UI->>API: Resolve report with expected version
    API->>DB: Begin transaction
    API->>DB: Validate and update report
    API->>DB: Append history and outbox event
    API->>DB: Commit
    API-->>UI: Updated report
    Worker->>DB: Claim pending outbox delivery
    Worker->>Provider: Send using delivery key
    Provider-->>Worker: Accepted or failed
    Worker->>DB: Record attempt and next state
```

Use at-least-once job handling with deduplication. Provider acceptance is not proof that a resident read a message. Record separate states for queued, processing, provider-accepted, failed, and delivery-confirmed where supported.

### 16.3 Retry policy

Retry temporary errors with bounded exponential backoff and jitter. Do not retry invalid recipients indefinitely. Move repeatedly failing jobs to a reviewable failed state. Worker claims need a lease/visibility timeout so abandoned jobs can be recovered. Confirm provider idempotency semantics before claiming duplicate-free external delivery.

## 17. Analytics and operational metrics

### 17.1 Proposed definitions

| Metric | Definition |
| --- | --- |
| Scheduled stops | Eligible dated pickup tasks in the selected local service period, excluding explicitly canceled work |
| Completed stops | Eligible tasks with accepted Completed outcome under the selected service-date scope |
| Completion rate | Completed eligible tasks divided by all eligible scheduled tasks; null when denominator is zero |
| Open reports | Reports currently Open or In progress within the selected scope |
| Unassigned reports | Actionable reports without an active responsible team/owner |
| Delayed collections | Non-terminal eligible tasks beyond the agreed service-window rule |
| Exceptions | Count of defined exception events or affected tasks; the UI must state which interpretation is used |
| Active vehicles | Distinct vehicles assigned to active runs in scope, not merely records whose static status is Active |
| Resolution duration | Resolved timestamp minus creation timestamp, with policy for reopened reports specified |
| Reports resolved during period | Resolution events within the selected period, distinct from current resolved backlog |

### 17.2 Consistency rules

Dashboard, chart, area table, and export must share filter definitions. If a dashboard intentionally shows all areas while a table shows one area, label that distinction visibly. Include period start/end, service time zone, and `asOf` freshness in aggregate responses.

Decide whether historical completion figures are reconstructed “as of end of service day” or reflect late completions known today. Both can be useful, but they answer different questions. Late updates and corrections must invalidate affected aggregates.

### 17.3 Data aggregation approach

Begin with indexed database queries for operational summaries. Add materialized views or summary tables only when measured query cost requires them. Document refresh intervals and display staleness. Never mix seeded Figma totals with real database rows in the production environment.

The sample completion values, exception totals, and resolved counts in the existing UI are presentation fixtures, not validated performance results for a real service.

## 18. Security, privacy, and access enforcement

### 18.1 Authentication baseline — proposed

Choose either an established identity provider or a deliberately implemented local identity service. For browser sessions, a same-origin server session using Secure, HttpOnly cookies is a proposed baseline. Session expiry, revocation, CSRF protection, and origin checks must be designed together. Do not put long-lived privileged tokens in browser local storage.

If local passwords are used, apply a vetted password-hashing library, rate-limited authentication/recovery, single-use expiring reset tokens, and safe account enumeration behavior. Require additional protection for privileged administrators according to organizational policy. Exact mechanisms depend on the selected identity solution.

### 18.2 Authorization and input handling

Apply deny-by-default permissions, organization/area scoping, ownership checks, assignment checks, and field-level response filtering. Validate inputs on the server with bounded lengths, allowed enums, dates, identifiers, numeric ranges, and reference consistency. Use parameterized database access and safe output encoding. Avoid rendering untrusted HTML.

### 18.3 Export and upload safety

Exports must be authorized independently of screen access. Preserve CSV escaping and formula neutralization for user-supplied values. For large exports, generate a private expiring object and recheck download authorization.

Uploads require limits, private storage, verified content type, scanning/quarantine strategy, and safe filenames. Avoid trusting an extension or client-provided MIME type alone. Restrict external URL fetching to prevent unintended internal-network access if remote attachment import is ever added.

### 18.4 Threat scenarios

| Threat | Required control |
| --- | --- |
| Resident changes report ID in URL | Object ownership and area checks on server |
| Collector marks another team's work complete | Assignment/revision validation |
| Administrator exports another ward | Apply scope to export query and download |
| Stolen browser session | Secure cookies, expiry, revocation, session monitoring |
| Cross-site mutation attempt | CSRF/origin protections appropriate to session design |
| Malicious note or filename | Safe rendering, validation, bounded content |
| Duplicate completion after retry | Client event ID and idempotent command handling |
| Forged telemetry | Device credentials, replay protection, bounds checks |
| Exposed evidence link | Private objects and short-lived authorized access |
| Operator edits history directly | Restricted database roles, append-only audit strategy, backups |

### 18.5 Privacy and retention

Potential personal data includes names, contact details, residential locations, report photos, access instructions, and staff location traces. Define collection purpose, access roles, retention periods, deletion/anonymization procedures, and support escalation before real data is imported.

Retention durations and applicable legal requirements have not been established. This design makes no jurisdiction-specific compliance claim. Keep operational history attributable where required while minimizing unnecessary personal data and honoring the eventual approved policy.

## 19. Reliability, concurrency, and offline behavior

### 19.1 Transaction boundaries

Report assignment/resolution, route publication, resource allocation, task completion, and permission changes are transactional operations. Associated history and outbox records should commit with the state mutation. External provider calls should occur outside the transaction through a durable job.

### 19.2 Optimistic concurrency

Each mutable aggregate has a version. A client sends `expectedVersion`. The server updates only if the current version matches. A mismatch returns a conflict and sufficient safe information for review. Do not automatically overwrite assignment or resolution edits after a stale refresh.

Cross-resource invariants such as overlapping vehicle runs require database-level protection or appropriate locking in addition to per-record version checks.

### 19.3 Idempotency

Scope idempotency keys to actor/organization and command. Save a request hash and committed result. Retrying the same key and payload returns the original accepted result; the same key with a different payload returns a conflict. Define retention according to retry/offline windows. A provisional 24-hour retention may suit online commands but must be extended or supplemented with persistent event IDs for longer offline workflows.

### 19.4 Offline collector design — future extension unless required for MVP

Cache only assigned work and the minimum needed personal data. Queue commands with stable event IDs, resource version/revision, occurred-at time, and evidence references. Display pending, synchronized, and conflicted states distinctly. Synchronize in a controlled order on reconnect.

The server rechecks authorization and current assignment at synchronization time. Conflicting or revoked work requires review rather than blind last-write-wins. A queued completion must not disappear silently. Photo upload can synchronize separately while the task shows evidence-pending status under an agreed rule.

The current admin local storage demo is not an offline synchronization implementation.

### 19.5 Degraded behavior

Map failure should leave the stop list usable. Notification failure should leave saved work committed. Analytics delays should show stale/unknown values. API outages should display retry and preserve unsent form input where appropriate. Storage failures must not produce a false success confirmation.

## 20. Performance and quality targets

The following are provisional engineering targets for planning and must be validated with realistic data and infrastructure. They are not measured current service guarantees.

| Area | Proposed initial target |
| --- | --- |
| Normal list/detail APIs | p95 under 500ms at the agreed pilot load, excluding provider calls |
| Normal transactional commands | p95 under 1 second excluding asynchronous job execution |
| Admin initial load | Usable within 3 seconds on an agreed representative device/network |
| Notification queue | Most ordinary events processed within 60 seconds while providers are healthy |
| Availability | Candidate pilot target 99.5% monthly; operational ownership must be agreed |
| Recovery point objective | Candidate maximum 15 minutes of data loss where infrastructure supports it |
| Recovery time objective | Candidate recovery within 4 hours, demonstrated by restore exercise |
| Accessibility | Target WCAG 2.2 AA for the delivered interfaces, subject to a full audit |
| Responsive layouts | Desktop, tablet, and mobile workflows without document-level horizontal overflow |

### 20.1 Load model for testing

Use a synthetic pilot dataset, for example 10,000 collection locations, 100,000 task records, and 50 concurrent mixed users. These are test assumptions, not known requirements or capacity claims. Include realistic report histories, per-area distributions, route overlap attempts, exports, and background jobs. Replace assumptions with observed service demand before sizing production.

### 20.2 Maintainability

Keep domain types explicit, commands small and testable, database migrations versioned, and contracts documented. Avoid embedding business rules only in UI event handlers. Preserve design tokens and component reuse. Dependency upgrades require the relevant build, workflow, and security checks rather than assuming a successful install proves compatibility.

## 21. Environments, configuration, and deployment

### 21.1 Current Windows development environment

The user has Node.js, VS Code, Git, Docker, PostgreSQL, and Python installed. Only Node/npm are required for the existing frontend. The recorded implementation environment used Node 22.13.1 and npm 10.9.2. The source folder is:

```text
C:\Users\infon\.codex\.chatgpt-projects\g-p-6b0d04fc728c819194a34aad47307942\admin-portal
```

From the project root in PowerShell:

```powershell
Set-Location .\admin-portal
npm ci
npm run dev
```

Development URL: `http://127.0.0.1:5173`. Vite can report a conflict if the same project is already being served; use the existing server or stop its terminal process before starting another instance.

### 21.2 Current verification commands

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm run preview
```

The production build is written to `admin-portal/dist/`. Preview normally uses `http://127.0.0.1:4173`. Browser test screenshots are written under `admin-portal/test-results/screenshots/`.

### 21.3 Proposed full-stack environments

| Environment | Purpose | Data policy |
| --- | --- | --- |
| Local | Development and automated tests | Synthetic records; isolated local database |
| CI | Repeatable builds, migrations, and tests | Ephemeral synthetic database |
| Staging | Integrated workflow/provider testing | Synthetic or explicitly approved anonymized data |
| Production | Actual service operations | Approved real data with access controls, backup and monitoring |

A proposed local Docker Compose stack may contain API, worker, PostgreSQL, and optional development object storage/delivery tools. No Compose file or backend container is included in the present project. Do not imply that installed Docker/PostgreSQL are already configured for SmartWaste.

### 21.4 Proposed configuration boundary

| Configuration | Location | Secret? |
| --- | --- | --- |
| Public API origin, environment label | Frontend build/runtime config | No |
| Database connection | Backend secret/environment configuration | Yes |
| Session signing/encryption material | Backend secret management | Yes |
| Provider credentials and webhook secrets | Worker/backend secret management | Yes |
| Object storage credentials | Backend/worker secret management | Yes |
| Service time zone and working calendar | Organization configuration in database | No, but access controlled |
| Allowed origins and upload limits | Server configuration | Usually not secret |

Use `.env.example` with placeholders when backend configuration is introduced. The current frontend needs no environment file. Keep secrets out of source control and out of any `VITE_*` client variable.

### 21.5 Production deployment plan — proposed

Serve built frontend assets through an HTTPS static host/reverse proxy. Forward `/api` to the backend under a compatible same-origin session design. Run API and workers as managed processes or containers. Keep PostgreSQL and private storage unreachable from public clients. Apply security headers and route fallback without masking API errors as HTML.

Use readiness/liveness probes, reviewed database migrations, environment-scoped secrets, restricted database roles, and explicit rollout/rollback procedures. Use expand/contract schema changes when old and new application versions may overlap. Do not run the Vite development server as a production service.

## 22. Testing and acceptance criteria

### 22.1 Existing recorded validation

`admin-portal/VALIDATION.md` records a successful clean installation, TypeScript/production build, 3 unit tests, 8 Playwright browser tests, local SVG geometry checks, visual review, and no document overflow at tablet/mobile widths. It also records zero dependency vulnerabilities at the time of that validation. These are historical results from the frontend implementation, not tests rerun merely by writing this document or a permanent security guarantee.

Existing unit tests cover combined filtering and CSV quoting/formula neutralization. Browser tests cover navigation, report handling, schedule edits/date filtering/export, route assignment, simulated optimization, staff/permission edits, settings persistence, dialog focus, and responsive views. Chromium was tested; Firefox, WebKit, physical devices, and a complete screen-reader audit were not.

### 22.2 Proposed testing layers

| Layer | Essential coverage |
| --- | --- |
| Domain unit tests | Status transitions, recurrence, eligibility, metric formulas, time-zone boundaries |
| Database integration | Constraints, transactions, task generation uniqueness, resource overlap, history/outbox atomicity |
| API contract tests | DTO validation, pagination, error shape, version conflicts, idempotent retries |
| Authorization tests | Cross-resident, cross-area, cross-organization, unassigned collector, suspended account |
| Frontend component/workflow | Loading/error/empty states, filters, edits, conflict recovery, keyboard behavior |
| End-to-end | Resident report through staff resolution; schedule through collector outcome |
| Upload/export security | Ownership, limits, malicious formats, expiring access, CSV safety |
| Background processing | Retry, deduplication, provider failure, worker crash recovery |
| Performance | Realistic list/aggregate queries, concurrent dispatch, queue buildup, exports |
| Recovery | Restore database/objects, replay pending jobs safely, verify access after recovery |
| Accessibility | Keyboard, contrast, zoom, screen readers, touch targets, announcements |

### 22.3 Operational MVP acceptance scenarios

1. A resident can submit and later view their report, but cannot retrieve another resident's private report.
2. A scoped administrator can assign that report; an out-of-scope administrator cannot mutate or export it.
3. The report timeline records assignment and resolution actors/times, and a failed notification does not undo resolution.
4. Running schedule generation twice produces one task for each intended occurrence.
5. Two concurrent dispatch attempts cannot allocate the same vehicle/team to incompatible overlapping runs.
6. A collector can complete an assigned task once; retries do not create duplicate outcomes or counts.
7. A stale administrator edit returns a conflict and preserves the accepted newer change.
8. Dashboard totals match the defined database queries under the same date/area filters.
9. A suspended user loses operational access according to the agreed session-revocation behavior.
10. A deployment can be restored from backup within the approved recovery targets in an observed exercise.

## 23. Observability, operations, and recovery

### 23.1 Logs and audit records

Use structured logs with request ID, actor reference where appropriate, operation, entity ID, outcome, duration, and safe error code. Do not log passwords, session tokens, full upload URLs, private photo contents, or unnecessarily detailed residential information. Domain history, security audit, and diagnostic logs serve different purposes and should have separate access/retention policies.

### 23.2 Metrics and alerts

Monitor API latency/error rates, authentication anomalies, database connections/storage, worker backlog/age, failed job counts, task-generation freshness, notification failures, object upload failures, and aggregate refresh age. Alert thresholds must be actionable and assigned to an owner. An alert without an operator or recovery procedure is not a complete operational control.

### 23.3 Backup and recovery

Plan encrypted database backups, restoration verification, object-storage retention/versioning where appropriate, and protected access to backup credentials. Database-only backups are insufficient if reports depend on photos stored elsewhere. Preserve a manifest or metadata sufficient to reconcile database attachment records and objects.

Document recovery steps: isolate incident, select restore point, restore database/objects, apply compatible application version, validate authorization and key workflows, reconcile pending external deliveries, then resume service. Test restoration regularly; backup job success alone does not prove recoverability.

### 23.4 Operator runbooks to create

- API unavailable or high error rate.
- PostgreSQL storage/connection exhaustion.
- Schedule generator stopped or duplicate-task incident.
- Vehicle breakdown and active-run reassignment.
- Notification provider outage or dead-letter backlog.
- Evidence upload/quarantine failure.
- Compromised account/session revocation.
- Data correction, export request, and approved retention/deletion request.
- Backup restore and release rollback.

## 24. Implementation roadmap

### Phase 0 — Completed frontend foundation

Deliverables already present: seven Figma-based admin screens, shared UI components, responsive styles, local assets/fonts, sample data, local mock workflows, setup instructions, and frontend tests.

### Phase 1 — Domain agreement and backend foundation

Confirm operating organization, identity approach, roles/scopes, data model, lifecycle rules, time zone, and service calendar. Select backend framework/database tooling. Create migrations, seed data, authentication, authorization, validation, audit/outbox infrastructure, and an API contract. Exit when permission boundaries and core transactional behavior have integration tests.

### Phase 2 — Connect admin workflows

Replace whole-document local storage with resource APIs. Implement real reports, teams, fleet, service configuration, plans, dated tasks, and route runs. Add conflict/error handling and database-derived metrics. Remove demo-only controls from the live environment. Exit when an administrator can plan a service day and resolve reports with shared durable records.

### Phase 3 — Resident and collector interfaces

Design and implement task-focused resident/collector experiences, verify ownership and assignments, add evidence handling and delivery preferences, and test the complete service journey. Decide whether limited offline operation is mandatory for pilot launch. Exit when a real authenticated end-to-end workflow works across all roles using synthetic pilot data.

### Phase 4 — Operational readiness and pilot

Complete accessibility/security review, load tests, observability, runbooks, restore exercises, staging validation, staff onboarding, and pilot acceptance. Import real data only after privacy/access/retention decisions are approved. Exit when the service owner accepts the operational workflow and recovery process.

### Phase 5 — Optional optimization and integrations

Evaluate map/navigation providers, route optimization, live tracking, physical sensors, forecasting, and third-party integrations against observed operational needs. Each extension requires explicit inputs, failure behavior, permission/data policies, validation, and cost ownership.

## 25. Risks, assumptions, and unresolved decisions

### 25.1 Assumptions used in this design

| Assumption | Consequence if wrong |
| --- | --- |
| Start with one operating organization | Multi-tenant requirements may change access, isolation, billing, and deployment design |
| PostgreSQL is the planned durable datastore | A different datastore requires revisiting transactions, constraints, and migrations |
| Admin web portal remains the first integration surface | Mobile-native priorities may change authentication/offline architecture |
| Collection can be represented as dated location/category tasks | Complex commercial or bulk services may require additional task semantics |
| Routes can begin with manual templates | If automatic optimization is mandatory at launch, scope and provider evaluation expand |
| No payments or billing are required initially | Financial workflows would add new entities, security, and reconciliation requirements |
| Current Figma admin screens remain the visual baseline | Significant redesign requires new acceptance references |

### 25.2 Principal risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Demo mistaken for operational system | Lost/shared data assumptions and false service claims | Clear environment labeling; remove fixtures from live mode |
| Undefined task/route/schedule concepts | Inconsistent APIs and counts | Agree domain model before database integration |
| Weak scope enforcement | Exposure of resident or staff data | Server checks and systematic cross-scope tests |
| Concurrent assignments | Vehicle/team conflicts and overwritten edits | Database protection, transactions, versioned commands |
| Unreliable connectivity | Missing or duplicate collector updates | Explicit sync design and idempotent event handling |
| Poor address/coordinate data | Unusable route plans | Location verification and list-based fallback |
| Undefined metrics | Misleading performance claims | Shared definitions and query-based acceptance tests |
| Provider dependence | Unavailable maps/messages or unexpected cost | Adapters, bounded retries, fallback workflows, agreed budget |
| Evidence growth and privacy | Storage costs and data exposure | Upload controls, access limits, retention and recovery plan |
| Expanding feature scope | Delayed usable release | Phase gates and explicit future-extension decisions |

### 25.3 Decisions requiring confirmation

1. Which municipality/organization and service-area structure will operate the system?
2. How many residents, locations, daily tasks, teams, vehicles, and concurrent users must the pilot support?
3. Is the service for households, shared bins, businesses, public spaces, or a combination?
4. Who can register residents and verify service-location relationships?
5. Which identity provider or local authentication approach will be used?
6. Are administrator subroles and ward-level scopes required from the first release?
7. Which backend framework, migration tooling, hosting, and object storage will be selected?
8. What are the collection windows, recurrence rules, holiday policy, and definition of a missed pickup?
9. Who may resolve/reopen reports and what evidence is required?
10. Is offline collector operation required for the pilot?
11. Which notification channel and delivery policies are acceptable?
12. Are live tracking, navigation, automatic optimization, or physical sensors actually required?
13. What personal-data retention, evidence retention, and staff-location policies apply?
14. What availability, response, backup, and recovery commitments can the operating team support?
15. Which languages, accessibility needs, and devices must be supported beyond the current English web interface?

There is no blocker to using the current frontend demo. These decisions gate a safe, consistent operational backend and release; they do not imply that the proposed features are already implemented.

## 26. Glossary and maintenance

| Term | Meaning in SmartWaste |
| --- | --- |
| Ward / service area | Geographic or administrative service scope |
| Resident | User receiving or requesting collection service |
| Collector | Individual staff user performing assigned work |
| Team | Group of staff assigned to collection work |
| Collection location | Place at which a collection task occurs |
| Schedule plan | Recurrence and service rules generating work |
| Pickup task | One dated service occurrence at a location for a category |
| Route template | Reusable ordered collection plan |
| Route run | Dated execution with resources, revision, and stop outcomes |
| Report | Citizen/staff issue requiring review or resolution |
| Exception | Operational departure from planned work, with a reason/event |
| Outbox | Durable record allowing post-commit job/delivery processing |
| Idempotency | Repeated equivalent requests have one accepted operational effect |
| Optimistic concurrency | Rejecting stale edits using a resource version |
| RPO | Maximum approved recoverable data-loss window |
| RTO | Maximum approved service-recovery duration |

### 26.1 Documentation maintenance rules

Update this file when domain rules, API contracts, schema, role permissions, architecture, metric definitions, or deployment responsibilities change. Change the document version/date and record the decision owner for approved policy changes. Move a capability from Proposed to Implemented only after its source, tests, and operational behavior support that claim.

Keep `admin-portal/README.md` focused on running the frontend and `admin-portal/VALIDATION.md` focused on observed validation. This document is the system-wide design baseline. Production endpoint specifications and migrations should become executable companion artifacts rather than relying on this prose alone.

### 26.2 Initial change record

| Version | Date | Change |
| --- | --- | --- |
| 1.0 | 30 November 2026 | Created detailed system design grounded in the existing admin frontend, with explicitly labeled proposed backend and complete-product design |
| 1.1 | 14 December 2026 | Status note updated for the built auth backend, admin sign-in and mobile app; module progress moved to `PROGRESS.md`; supervisor visits in `SUPERVISOR-LOG.md`; task plan and mid-defence scope in `PROGRESS.md` §5. Note: the route algorithm follows proposal §5.3.3 (priority scoring, demand aggregation, route optimization, dynamic re-optimization), which takes precedence over the "optional optimization" wording in §14.2 |
| 1.2 | 14 December 2026 | Backend moved from Node/Express/Prisma to Python/FastAPI/SQLAlchemy/Alembic to match the proposal's software requirements. API contract (§12), error envelope (§12.5) and database tables unchanged |
| 1.3 | 14 December 2026 | PostGIS added (proposal: PostgreSQL/PostGIS). New `zones` table (collection zones as polygons inside a ward; active zones may not overlap). §11.3 `collection_locations` built with a PostGIS point and an automatic zone; a resident's home location replaces the separate `resident_locations` table for now (one active home per resident). `service_areas.boundary_reference` is a PostGIS outline computed from the ward's zones. Registration takes a GPS point and finds the zone (proposal §5.3.1 step 1). New endpoints in `backend/README.md` |
| 1.4 | 14 December 2026 | Admin portal Settings page manages collection zones on the live API (`GET/POST/PATCH /zones`, `GET /collection-locations`). The zone map is an SVG drawn from the real coordinates; street tiles arrive with the map task (T10). Boundaries are entered as "latitude, longitude" corners or pasted GeoJSON |
| 1.5 | 14 December 2026 | Citizen requests and reports built (§11.6 `reports`, `report_events`; photos in `report_photos` instead of a general `attachments` table). **Report states follow the proposal** ("verify, assign, monitor, and close"): SUBMITTED → VERIFIED → ASSIGNED → CLOSED, plus REJECTED; this replaces the §7.2 diagram. Location is the phone's GPS point with its accuracy, or the registered home as fallback; the zone is found from the point. Photo upload is two steps (`POST /report-photos`, then `photoIds`), stored privately on the API server (§15.2's upload-permission flow deferred until object storage exists). Endpoints in `backend/README.md` |
| 1.6 | 14 December 2026 | Municipal verification built (§5.4 Reports): verify (urgency 1–5), reject with a reason, assign to an active collector of the ward, close with a resolution; each step adds a citizen-visible history entry and an optional staff-only note; optimistic locking on every action. The admin portal Reports page now uses the API. Comments, evidence on closing and reopening are not built |
| 1.7 | 14 December 2026 | Priority scoring (proposal §5.3.3 stage 2) built: `0.30·Urgency + 0.25·WaitingTime + 0.20·WasteAmount + 0.15·SanitationRisk + 0.10·MissedHistory`, each factor normalized to 0–1 by the team's rules (PROGRESS.md), score out of 100, computed on read for VERIFIED and ASSIGNED reports. Reports page sorts by priority and shows the breakdown; `GET /reports?sort=priority` is the input to route planning |
| 1.8 | 14 December 2026 | Vehicle tracking (supervisor suggestion S-2): the collector's phone shares GPS while the route screen is open; readings are filtered (accuracy > 30 m, impossible jumps > 25 m/s, out-of-order, stale, future) and all are stored in `vehicle_positions` with the reason. Admins see live positions and the raw vs filtered track; residents see the nearest vehicle of their ward on a map with distance and a rough arrival time (straight line × 1.4 at 15 km/h until OSRM). Tracking is foreground-only, not the background service the earlier design assumed |
| 1.9 | 14 December 2026 | The collector app's illustrative route drawing is replaced by a real OpenStreetMap street map with the stops, the route line and the vehicle's live position (no native map library, so it works in Expo Go and on the web). Stops still have demo coordinates; the line follows roads once OSRM routing (T8) exists |
| 1.10 | 14 December 2026 | Testing is limited to one area: ward "Sundarichowk, Pepsicola" with zone P1, a 50 m circle around Aksharaa School; all other wards and zones are switched off. The admin portal's zone map and live-tracking track now draw on real OpenStreetMap tiles instead of a plain projection. Ports are fixed: API 4000, admin portal 5173, mobile web 8081 |
| 1.11 | 14 December 2026 | The admin portal's maps move from OpenStreetMap tiles to the Google Maps JavaScript API (key kept out of the repository). The test zone grows from a 50 m to a 1 km circle around Aksharaa School. The mobile app still uses OpenStreetMap tiles. Road routing remains OSRM, as the proposal names |
| 1.12 | 14 December 2026 | Vehicles and collection routes built (algorithm stages 3–5, §14.2): clustering, OR-Tools optimization, OSRM or estimated distances, publishing to the driver, driver stop actions, incidents and dynamic re-optimization; admin Routes page on Google Maps. FR-RTE-05 is overridden by the proposal for re-optimized revisions. §3.1, §5.5, §14.1, §14.2 updated |
| 1.11 | 14 December 2026 | All demo data removed from the admin portal (sample reports, schedules, routes, users, settings, analytics, the sample chart and stat tiles, the illustrative Figma route map, and the `localStorage` repository). Overview links to the live pages; Collections, Analytics and route planning show "Not built yet" until their modules exist (§3.1, §3.2). |

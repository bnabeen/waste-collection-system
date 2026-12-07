# SmartWaste — Backend Foundation (Phase 1)

**Project:** Smart Waste Collection System (CAPJ356 Project II)  
**Document version:** 1.0  
**Prepared:** 7 December 2026  
**Companion to:** [`sysem-design.md`](sysem-design.md) (system design) and [`admin-portal/`](admin-portal/) (existing frontend)  
**Status:** Proposed design for Phase 1. No backend code exists yet; this document is the blueprint to build it.

> All diagrams use Mermaid. They render in GitHub, in VS Code with the *Markdown Preview Mermaid Support* extension, and at <https://mermaid.live>. Mermaid has no native UML use-case diagram type, so the use-case diagrams below use a flowchart with actors and oval use cases. Redraw them in draw.io or StarUML if your report needs strict UML notation.

## Contents

1. [Scope of Phase 1](#1-scope-of-phase-1)
2. [Technology stack and frameworks](#2-technology-stack-and-frameworks)
3. [Backend architecture and folder structure](#3-backend-architecture-and-folder-structure)
4. [Flowcharts](#4-flowcharts)
5. [Use case diagrams](#5-use-case-diagrams)
6. [Data flow diagrams (DFD 0, 1, 2)](#6-data-flow-diagrams)
7. [Entity relationship diagrams](#7-entity-relationship-diagrams)
8. [Database schema (data dictionary)](#8-database-schema-data-dictionary)
9. [ORM: Prisma schema](#9-orm-prisma-schema)
10. [Extra SQL constraints (custom migration)](#10-extra-sql-constraints-custom-migration)
11. [Core code skeleton](#11-core-code-skeleton)
12. [Environment, Docker and setup](#12-environment-docker-and-setup)
13. [Connecting the admin portal](#13-connecting-the-admin-portal)
14. [Testing plan](#14-testing-plan)
15. [Phase 1 checklist and exit criteria](#15-phase-1-checklist-and-exit-criteria)

---

## 1. Scope of Phase 1

Phase 1 builds the shared server that every interface (admin, resident, collector) will use:

| In Phase 1 | Not in Phase 1 |
| --- | --- |
| PostgreSQL database, migrations, seed data | Resident and collector user interfaces (Phase 3) |
| Login, sessions, logout, staff invitations | Live GPS tracking, sensors, route optimization (Phase 5) |
| Role + service-area permission checks on every request | SMS provider integration (email only at first) |
| REST API `/api/v1` for config, users, teams, vehicles, schedules, tasks, routes, reports | Offline sync for collectors (decide in Phase 3) |
| Schedule generation job, notification outbox worker | Payments, billing |
| Audit log, optimistic concurrency, idempotency | Production hosting |
| Automated tests for permissions and transactions | |

---

## 2. Technology stack and frameworks

The backend uses **TypeScript on Node.js**, the same language as the existing React admin portal, so types and validation rules can be shared and the team learns one language.

### 2.1 Selected stack

| Layer | Framework / library | Purpose | Why this choice |
| --- | --- | --- | --- |
| Runtime | **Node.js 22 LTS** | Runs the API and worker | Already installed; same as frontend tooling |
| Language | **TypeScript** | Static typing | Shared models with `admin-portal` |
| HTTP framework | **Express 5** | Routing, middleware | Simple, well documented, async errors handled natively in v5 |
| Database | **PostgreSQL 16** | Durable relational storage | Transactions, constraints, exclusion constraints, JSON |
| ORM | **Prisma ORM 6.x** | Schema, migrations, type-safe queries | Schema file doubles as documentation; generated TS types |
| Validation | **Zod** | Request body / query validation | One schema gives runtime checks and TS types |
| Password hashing | **argon2** | Hash user passwords | Modern memory-hard algorithm |
| Sessions | Own `sessions` table + **cookie-parser** | HttpOnly session cookie | Revocable sessions, no tokens in localStorage |
| Security middleware | **helmet**, **cors**, **express-rate-limit** | Security headers, origin control, brute-force limits | Standard Express hardening |
| Background jobs / cron | **pg-boss** | Daily schedule generation, export jobs | Uses PostgreSQL itself — no Redis needed |
| Recurrence rules | **rrule** | Expand `FREQ=WEEKLY;BYDAY=MO,TH` into dates | Standard iCalendar RRULE format |
| Dates and time zones | **luxon** | Convert local service windows ↔ UTC | Reliable IANA time-zone support (`Asia/Kathmandu`) |
| File uploads | **multer** + **file-type** | Receive photos, verify real MIME type | `file-type` checks magic bytes, not just extension |
| Email | **nodemailer** (+ **Mailpit** in dev) | Send notifications | Mailpit catches all mail locally |
| CSV export | **csv-stringify** | Stream CSV exports | Handles quoting; formula neutralization added in code |
| Logging | **pino**, **pino-http** | Structured JSON logs with request IDs | Fast; redaction support for secrets |
| API documentation | **@asteasolutions/zod-to-openapi** + **swagger-ui-express** | OpenAPI spec generated from Zod schemas | Docs stay in sync with validation |
| Testing | **Vitest** + **Supertest** | Unit, integration, API tests | Vitest is already used by the frontend |
| Dev tools | **tsx**, **ESLint**, **Prettier** | Run TS directly, lint, format | Fast dev loop |
| Containers | **Docker Compose** | Local PostgreSQL + Mailpit | Docker already installed |
| Frontend addition | **@tanstack/react-query** | Server-state caching in admin portal | Loading/error/refetch handling for API calls |

### 2.2 Alternatives considered

| Option | Verdict |
| --- | --- |
| NestJS (TypeScript) | Good structure, but more concepts (decorators, DI modules) for a student team. Express + a fixed module layout gives similar separation. |
| Django + DRF (Python) | Strong admin and ORM, but a second language next to the React/TS frontend. |
| Laravel (PHP) | Same issue: a second language and separate type system. |
| TypeORM / Sequelize / Drizzle | Prisma chosen for its readable schema file, migrations and generated types. Drizzle is a fine lighter alternative. |
| MongoDB | Rejected: the domain needs relations, transactions and uniqueness constraints. |

### 2.3 Install commands

The project uses ES modules (`"type": "module"` in `package.json`) because `file-type` is ESM-only. Prisma is pinned to version 6 so the schema in §9 works unchanged (Prisma 7 moves the database URL into `prisma.config.ts`).

```powershell
New-Item -ItemType Directory -Force backend; Set-Location backend; npm init -y
```

```powershell
npm i express@5 @prisma/client@6 zod argon2 cookie-parser helmet cors express-rate-limit pg-boss rrule luxon multer file-type nodemailer csv-stringify pino pino-http swagger-ui-express @asteasolutions/zod-to-openapi
```

```powershell
npm i -D typescript tsx prisma@6 @types/node @types/express @types/cookie-parser @types/cors @types/multer @types/luxon @types/nodemailer @types/swagger-ui-express vitest supertest @types/supertest eslint prettier
```

---

## 3. Backend architecture and folder structure

### 3.1 Layered architecture

```mermaid
flowchart TB
    Client["Admin portal / Resident app / Collector app"] -->|"HTTPS JSON, session cookie"| MW
    subgraph API["Express API process"]
        MW["Middleware: helmet, cors, rate limit, pino-http, cookie-parser"]
        AUTH["requireAuth: load session and roles"]
        ROUTER["Module routers /api/v1/..."]
        VALID["Zod validation"]
        SVC["Service layer: business rules, permission checks"]
        REPO["Prisma client"]
        ERR["Central error handler"]
        MW --> AUTH --> ROUTER --> VALID --> SVC --> REPO
        SVC -.->|"throws AppError"| ERR
    end
    REPO --> DB[("PostgreSQL")]
    subgraph WORKER["Worker process"]
        CRON["pg-boss cron: generate tasks, reminders"]
        OUTBOX["Outbox relay: send notifications"]
        EXPORT["Export job runner"]
    end
    DB <--> WORKER
    OUTBOX --> MAIL["SMTP / Mailpit"]
    SVC --> FILES[("Upload storage: local disk, later S3/MinIO")]
```

### 3.2 Folder structure

```text
backend/
├─ prisma/
│  ├─ schema.prisma            # §9
│  ├─ migrations/              # generated + custom SQL (§10)
│  └─ seed.ts                  # demo data matching admin-portal samples
├─ src/
│  ├─ app.ts                   # builds Express app (no listen) — used by tests
│  ├─ server.ts                # starts HTTP server
│  ├─ worker.ts                # starts pg-boss + outbox relay
│  ├─ config/env.ts            # Zod-validated environment variables
│  ├─ lib/
│  │  ├─ prisma.ts             # PrismaClient singleton
│  │  ├─ errors.ts             # AppError + error handler
│  │  ├─ logger.ts             # pino
│  │  ├─ authz.ts              # role/scope helpers
│  │  ├─ idempotency.ts        # Idempotency-Key handling
│  │  ├─ audit.ts              # writeAudit(tx, ...)
│  │  └─ csv.ts                # safe CSV (formula neutralization)
│  ├─ middleware/
│  │  ├─ requireAuth.ts
│  │  ├─ originCheck.ts        # CSRF protection for cookie sessions
│  │  └─ requestId.ts
│  ├─ modules/
│  │  ├─ auth/                 # login, logout, me, invitations
│  │  ├─ users/                # users, role assignments, suspend
│  │  ├─ config/               # service areas, categories, locations, calendar
│  │  ├─ fleet/                # teams, memberships, vehicles, unavailability
│  │  ├─ scheduling/           # schedule plans, task generation
│  │  ├─ collections/          # pickup tasks, events, outcomes
│  │  ├─ routes/               # templates, runs, stops, publish
│  │  ├─ reports/              # reports, events, links, resolution
│  │  ├─ attachments/          # upload, finalize, download
│  │  ├─ notifications/        # preferences, outbox relay
│  │  ├─ analytics/            # dashboard, aggregates, exports
│  │  └─ audit/                # audit log queries
│  │     # each module: *.router.ts, *.schema.ts (Zod), *.service.ts, *.dto.ts
│  └─ types/express.d.ts       # adds req.auth
├─ tests/
│  ├─ unit/
│  └─ integration/
├─ storage/uploads/            # dev upload folder (git-ignored)
├─ docker-compose.yml
├─ .env.example
├─ package.json
└─ tsconfig.json
```

### 3.3 Module → endpoint map (from `sysem-design.md` §12.2)

| Module | Endpoints |
| --- | --- |
| auth | `POST /auth/login`, `POST /auth/logout`, `GET /me`, `POST /staff-invitations`, `POST /invitations/{token}/accept` |
| users | `GET /users`, `PATCH /users/{id}/access`, `POST /users/{id}/suspend` |
| config | `GET/POST/PATCH /service-areas`, `GET/POST/PATCH /waste-categories`, `GET/POST/PATCH /collection-locations`, `GET/POST /calendar-exceptions` |
| fleet | `GET/POST/PATCH /teams`, `POST /teams/{id}/members`, `GET/POST/PATCH /vehicles` |
| scheduling | `GET/POST/PATCH /schedule-plans`, `POST /schedule-plans/{id}/generate` |
| collections | `GET /pickup-tasks`, `POST /pickup-tasks/{id}/start`, `/complete`, `/exceptions`, `/reschedule`, `/cancel` |
| routes | `GET/POST /route-templates`, `POST /route-runs`, `GET /route-runs/{id}`, `POST /route-runs/{id}/assignments`, `/publish`, `/start`, `/complete` |
| reports | `GET/POST /reports`, `GET /reports/{id}`, `POST /reports/{id}/assignments`, `/resolve`, `/reject`, `/reopen`, `/links` |
| attachments | `POST /attachments` (multipart), `GET /attachments/{id}` |
| analytics | `GET /dashboard`, `GET /analytics/collections`, `POST /exports`, `GET /exports/{id}` |
| audit | `GET /audit-events` |

---

## 4. Flowcharts

### 4.1 Overall system flow

```mermaid
flowchart TD
    Start([User opens SmartWaste]) --> HasSession{"Valid session cookie?"}
    HasSession -->|No| Login["Show login page"]
    Login --> Creds["Enter email and password"]
    Creds --> Check{"Credentials valid and account ACTIVE?"}
    Check -->|No| LoginErr["Show generic error, count attempt"] --> Login
    Check -->|Yes| CreateSession["Create session, set HttpOnly cookie"]
    HasSession -->|Yes| Role{"User role?"}
    CreateSession --> Role
    Role -->|Administrator / Supervisor| Admin["Admin portal: overview, reports, collections, routes, users, analytics, settings"]
    Role -->|Collector| Collector["Collector app: today's runs, stops, record outcomes"]
    Role -->|Resident| Resident["Resident app: schedule, submit report, track reports"]
    Admin --> Action["Perform action"]
    Collector --> Action
    Resident --> Action
    Action --> API["API checks permission + scope, validates, saves in transaction"]
    API --> Result{"Success?"}
    Result -->|Yes| Update["Update screen, queue notifications"]
    Result -->|No| ShowErr["Show error: validation, conflict, or no permission"]
    Update --> Logout{"Log out?"}
    ShowErr --> Action
    Logout -->|No| Action
    Logout -->|Yes| Revoke["Revoke session, clear cookie"] --> Done([End])
```

### 4.2 API request processing pipeline

```mermaid
flowchart TD
    Req([HTTP request]) --> RL{"Rate limit exceeded?"}
    RL -->|Yes| E429["429 Too Many Requests"]
    RL -->|No| Origin{"Mutation from allowed Origin?"}
    Origin -->|No| E403a["403 Forbidden"]
    Origin -->|Yes| Public{"Public route? e.g. login"}
    Public -->|No| Sess{"Session valid, not expired or revoked, user ACTIVE?"}
    Sess -->|No| E401["401 Unauthenticated"]
    Sess -->|Yes| Val
    Public -->|Yes| Val{"Zod validation passes?"}
    Val -->|No| E422["422 Validation error with field list"]
    Val -->|Yes| Idem{"Idempotency-Key already used?"}
    Idem -->|Same payload| Replay["Return stored response"]
    Idem -->|Different payload| E409a["409 Idempotency conflict"]
    Idem -->|New or none| Load["Load resource within organization"]
    Load --> Found{"Found and inside user's area scope?"}
    Found -->|No| E404["404 Not found"]
    Found -->|Yes| Perm{"Role allows this action?"}
    Perm -->|No| E403b["403 Forbidden"]
    Perm -->|Yes| Rule{"Valid state transition and expectedVersion matches?"}
    Rule -->|No| E409b["409 Conflict"]
    Rule -->|Yes| Tx["BEGIN: update row, version+1, append history, audit, outbox; COMMIT"]
    Tx --> Ok["200/201 JSON response with DTO"]
```

### 4.3 Login flow

```mermaid
flowchart TD
    A([POST /auth/login]) --> B["Normalize email to lowercase"]
    B --> C["Find user by organization + email"]
    C --> D{"User exists?"}
    D -->|No| H["Run dummy argon2 verify to keep timing equal"] --> F
    D -->|Yes| E{"argon2.verify password OK?"}
    E -->|No| F["401 Invalid email or password"]
    E -->|Yes| G{"Status ACTIVE?"}
    G -->|No| F
    G -->|Yes| I["Generate 32 random bytes token"]
    I --> J["Store SHA-256 hash in sessions with expiresAt"]
    J --> K["Set cookie sw_session: HttpOnly, Secure, SameSite=Lax"]
    K --> L["Update lastLoginAt, write audit event"]
    L --> M([200 with GET /me payload])
```

### 4.4 Report lifecycle flow

```mermaid
flowchart TD
    S([Resident submits report]) --> V{"Location belongs to resident and inputs valid?"}
    V -->|No| X["422 / 404 error"]
    V -->|Yes| Dup{"Similar open report at same location in last 48h?"}
    Dup -->|Yes| Suggest["Suggest existing report; resident may still submit"]
    Suggest --> Create
    Dup -->|No| Create["Create report OPEN + CREATED event + receipt notification"]
    Create --> Review["Admin reviews report"]
    Review --> Decide{"Decision"}
    Decide -->|Invalid| Reject["REJECTED with reason"]
    Decide -->|Duplicate| DupLink["DUPLICATE, link to primary report"]
    Decide -->|Valid| Assign["Assign team -> IN_PROGRESS"]
    Assign --> Work["Team performs recovery pickup or fix"]
    Work --> Done{"Issue fixed?"}
    Done -->|No| Unassign["Unassign -> back to OPEN with note"] --> Review
    Done -->|Yes| Resolve["RESOLVED: resolution code + public message"]
    Resolve --> Notify["Outbox: notify resident"]
    Notify --> Reopen{"Resident or admin reopens with reason?"}
    Reopen -->|Yes| Review
    Reopen -->|No| End([Closed])
    Reject --> Notify2["Notify resident"] --> End
    DupLink --> End
```

### 4.5 Schedule generation job (daily)

```mermaid
flowchart TD
    T([pg-boss cron 01:00 service time]) --> P["Load active schedule plans"]
    P --> Loop{"Next plan?"}
    Loop -->|None left| Fin([Job complete, log counts])
    Loop -->|Plan| H["Horizon = today .. today + 14 days, in area time zone"]
    H --> R["Expand RRULE into service dates within effectiveFrom..effectiveUntil"]
    R --> C["Apply calendar exceptions: skip NO_SERVICE dates, move SHIFT dates"]
    C --> L["For each date x each plan location, build occurrenceKey = planId:locationId:date:windowStart"]
    L --> W["Convert local window to UTC with luxon"]
    W --> I["createMany pickup_tasks with skipDuplicates"]
    I --> Note["Duplicate keys silently skipped -> job is idempotent"]
    Note --> Loop
```

### 4.6 Route run publishing

```mermaid
flowchart TD
    A([Admin clicks Publish run]) --> B{"Run status DRAFT or PUBLISHED and expectedVersion matches?"}
    B -->|No| E1["409 Conflict"]
    B -->|Yes| C{"Team and vehicle assigned and active?"}
    C -->|No| E2["422 Missing resources"]
    C -->|Yes| D{"Vehicle supports every task's waste category?"}
    D -->|No| E3["422 Incompatible category"]
    D -->|Yes| F{"Team or vehicle unavailable in this window?"}
    F -->|Yes| E4["409 Resource unavailable"]
    F -->|No| G{"Every stop's task SCHEDULED and not on another active run?"}
    G -->|No| E5["409 Task already assigned"]
    G -->|Yes| H["Transaction: status PUBLISHED, revision+1, publishedAt"]
    H --> I{"DB exclusion constraint: overlapping vehicle/team run?"}
    I -->|Violation| E6["Rollback -> 409 Overlap"]
    I -->|OK| J["Outbox: notify team members; audit event"]
    J --> K([200 Published run])
```

### 4.7 Collector records pickup outcome

```mermaid
flowchart TD
    A([Collector taps Complete / Missed]) --> B["App sends clientEventId, expectedVersion, outcome, note, photo ids"]
    B --> C{"clientEventId already stored?"}
    C -->|Yes| D["Return original result: no duplicate"]
    C -->|No| E{"Collector is member of team on the run that contains this task?"}
    E -->|No| F["404 / 403"]
    E -->|Yes| G{"Run ACTIVE and task SCHEDULED or IN_PROGRESS?"}
    G -->|No| H["409 Invalid transition"]
    G -->|Yes| I{"Outcome"}
    I -->|Completed| J["status COMPLETED, completedAt, completedBy"]
    I -->|Missed / blocked| K["status MISSED + reason code required"]
    J --> L["Append pickup_event, link attachments"]
    K --> L
    L --> M{"All stops on run terminal?"}
    M -->|Yes| N["Allow Finish run"]
    M -->|No| O["Show next stop"]
```

### 4.8 Notification outbox worker

```mermaid
flowchart TD
    A([Every 5 seconds]) --> B["Claim up to 20 rows: PENDING or FAILED due, or PROCESSING with expired lock; FOR UPDATE SKIP LOCKED"]
    B --> C{"Any rows?"}
    C -->|No| A
    C -->|Yes| D["Render template with payload"]
    D --> E["Send through nodemailer"]
    E --> F{"Provider accepted?"}
    F -->|Yes| G["state SENT, sentAt"]
    F -->|No| H{"attempts >= 5 or permanent error?"}
    H -->|Yes| I["state DEAD, keep lastError for review"]
    H -->|No| J["state FAILED, nextAttemptAt = now + 2^attempts min + jitter"]
    G --> A
    I --> A
    J --> A
```

---

## 5. Use case diagrams

### 5.1 Resident and collector

```mermaid
flowchart LR
    Resident(["👤 Resident"])
    Collector(["👤 Collector"])
    subgraph SYS["SmartWaste System"]
        UC1(["Log in / Log out"])
        UC2(["Register service location"])
        UC3(["View collection schedule"])
        UC4(["Submit report"])
        UC5(["Upload photo evidence"])
        UC6(["Track own reports"])
        UC7(["Reopen resolved report"])
        UC8(["Manage notification preferences"])
        UC9(["View assigned route runs"])
        UC10(["Start run"])
        UC11(["Record pickup outcome"])
        UC12(["Record exception / blocked stop"])
        UC13(["Finish run"])
    end
    Resident --- UC1
    Resident --- UC2
    Resident --- UC3
    Resident --- UC4
    Resident --- UC6
    Resident --- UC7
    Resident --- UC8
    Collector --- UC1
    Collector --- UC9
    Collector --- UC10
    Collector --- UC11
    Collector --- UC13
    UC4 -.->|"«extend»"| UC5
    UC11 -.->|"«extend»"| UC12
    UC12 -.->|"«include»"| UC5
    UC10 -.->|"«include»"| UC9
```

### 5.2 Administrator and system actors

```mermaid
flowchart LR
    Admin(["👤 Administrator"])
    Supervisor(["👤 Operations Supervisor"])
    Clock(["⏱ Scheduler (system)"])
    Mail(["✉ Notification Provider"])
    subgraph SYS["SmartWaste System"]
        A1(["Log in / Log out"])
        A2(["Invite staff"])
        A3(["Manage users, roles and area scopes"])
        A4(["Suspend user"])
        A5(["Manage service areas and waste categories"])
        A6(["Manage collection locations"])
        A7(["Manage teams and vehicles"])
        A8(["Create schedule plan"])
        A9(["Plan and publish route run"])
        A10(["Assign report to team"])
        A11(["Resolve / reject / mark duplicate"])
        A12(["Reschedule or cancel task"])
        A13(["View dashboard and analytics"])
        A14(["Export CSV"])
        A15(["View audit log"])
        S1(["Generate pickup tasks"])
        S2(["Send reminders and notices"])
        S3(["Validate permissions and scope"])
    end
    Admin --- A1
    Admin --- A2
    Admin --- A3
    Admin --- A4
    Admin --- A5
    Admin --- A6
    Admin --- A7
    Admin --- A8
    Admin --- A15
    Supervisor --- A1
    Supervisor --- A9
    Supervisor --- A10
    Supervisor --- A11
    Supervisor --- A12
    Supervisor --- A13
    Supervisor --- A14
    Supervisor -. "generalizes to" .-> Admin
    Clock --- S1
    Clock --- S2
    S2 --- Mail
    A2 -.->|"«include»"| S2
    A9 -.->|"«include»"| S3
    A11 -.->|"«include»"| S2
    A14 -.->|"«include»"| S3
    A8 -.->|"«extend»"| S1
```

*The Administrator inherits every Supervisor use case. Supervisors are scoped to their service areas; Administrators may have organization-wide scope.*

### 5.3 Use case descriptions (main cases)

| ID | Use case | Primary actor | Precondition | Main flow | Postcondition |
| --- | --- | --- | --- | --- | --- |
| UC4 | Submit report | Resident | Logged in, has a verified location | Choose location → issue type → description → optional photo → submit | Report OPEN, CREATED event, receipt queued |
| UC11 | Record pickup outcome | Collector | Run ACTIVE, collector in assigned team | Open stop → choose Completed/Missed → reason/photo → submit | Task terminal, pickup event stored |
| A9 | Plan and publish route run | Supervisor | Tasks exist for date | Create run → add stops → assign team + vehicle → publish | Run PUBLISHED, team notified |
| A10 | Assign report | Supervisor | Report OPEN in own area | Select team → save with expectedVersion | Report IN_PROGRESS, ASSIGNED event |
| A11 | Resolve report | Supervisor | Report IN_PROGRESS | Enter resolution code + public message | Report RESOLVED, resident notified |
| A2 | Invite staff | Administrator | Has user-management permission | Enter email, role, area → send | Invitation stored, email queued |
| S1 | Generate pickup tasks | Scheduler | Active plans | Expand RRULE, apply exceptions, insert tasks | Tasks exist for horizon, no duplicates |

---

## 6. Data flow diagrams

**Notation:** rectangle = external entity, circle = process, cylinder = data store, arrow = data flow.

| Store | Contents (tables) |
| --- | --- |
| D1 Users and Roles | users, role_assignments, invitations, team_memberships, resident_locations |
| D2 Sessions | sessions |
| D3 Service Configuration | organizations, service_areas, waste_categories, collection_locations, service_calendar_exceptions |
| D4 Fleet | teams, vehicles, vehicle_category_capabilities, resource_unavailability |
| D5 Schedule Plans | schedule_plans, schedule_plan_locations |
| D6 Pickup Tasks | pickup_tasks, pickup_events, task_followups |
| D7 Routes | route_templates, route_template_stops, route_runs, route_run_stops |
| D8 Reports | reports, report_events, report_links |
| D9 Attachments | attachments + files on disk |
| D10 Notification Outbox | notification_outbox, notification_preferences |
| D11 Audit Log | audit_events, export_jobs, idempotency_records |

### 6.1 DFD Level 0 (context diagram)

```mermaid
flowchart LR
    RES["Resident"]
    COL["Collector"]
    ADM["Administrator / Supervisor"]
    CLK["System Scheduler"]
    NP["Notification Provider (Email)"]
    SYS(("0<br/>SmartWaste<br/>System"))
    RES -->|"credentials, service location, report details, photos"| SYS
    SYS -->|"collection schedule, report status, notifications"| RES
    COL -->|"credentials, task outcomes, exceptions, evidence"| SYS
    SYS -->|"assigned runs, stop lists, task details"| COL
    ADM -->|"credentials, configuration, plans, assignments, resolutions, user changes"| SYS
    SYS -->|"dashboard, report lists, analytics, CSV exports, audit log"| ADM
    CLK -->|"time triggers"| SYS
    SYS -->|"messages to deliver"| NP
    NP -->|"delivery status"| SYS
```

### 6.2 DFD Level 1

```mermaid
flowchart LR
    RES["Resident"]
    COL["Collector"]
    ADM["Administrator"]
    CLK["Scheduler"]
    NP["Notification Provider"]

    P1(("1.0<br/>Authenticate and<br/>Manage Access"))
    P2(("2.0<br/>Manage Service<br/>Configuration"))
    P3(("3.0<br/>Plan Schedules and<br/>Generate Tasks"))
    P4(("4.0<br/>Plan Routes<br/>and Fleet"))
    P5(("5.0<br/>Execute<br/>Collections"))
    P6(("6.0<br/>Manage<br/>Reports"))
    P7(("7.0<br/>Send<br/>Notifications"))
    P8(("8.0<br/>Analytics<br/>and Export"))

    D1[("D1 Users and Roles")]
    D2[("D2 Sessions")]
    D3[("D3 Service Configuration")]
    D4[("D4 Fleet")]
    D5[("D5 Schedule Plans")]
    D6[("D6 Pickup Tasks")]
    D7[("D7 Routes")]
    D8[("D8 Reports")]
    D9[("D9 Attachments")]
    D10[("D10 Notification Outbox")]
    D11[("D11 Audit Log")]

    RES -->|"credentials"| P1
    COL -->|"credentials"| P1
    ADM -->|"credentials, invitations, role changes"| P1
    D1 -->|"user, roles, scopes"| P1
    P1 -->|"new users, role changes"| D1
    P1 -->|"session record"| D2
    P1 -->|"access audit"| D11
    P1 -->|"invitation email"| D10

    ADM -->|"areas, categories, locations, holidays"| P2
    RES -->|"service location request"| P2
    P2 -->|"configuration records"| D3
    P2 -->|"resident-location link"| D1

    ADM -->|"schedule plans"| P3
    CLK -->|"daily trigger"| P3
    D3 -->|"locations, calendar exceptions"| P3
    P3 -->|"plans"| D5
    D5 -->|"active plans"| P3
    P3 -->|"generated tasks"| D6
    P3 -->|"collection schedule"| RES

    ADM -->|"teams, vehicles, runs, assignments"| P4
    D6 -->|"eligible tasks"| P4
    P4 -->|"teams, vehicles"| D4
    D4 -->|"availability, capability"| P4
    P4 -->|"published runs, stops"| D7
    P4 -->|"assignment notice"| D10

    D7 -->|"assigned run, stops"| P5
    P5 -->|"stop list"| COL
    COL -->|"outcomes, exceptions, photos"| P5
    P5 -->|"task status, pickup events"| D6
    P5 -->|"run progress"| D7
    P5 -->|"evidence files"| D9

    RES -->|"report, photo"| P6
    P6 -->|"report status, timeline"| RES
    ADM -->|"assign, resolve, reject"| P6
    D6 -->|"related task"| P6
    P6 -->|"reports, events"| D8
    D8 -->|"report history"| P6
    P6 -->|"photos"| D9
    P6 -->|"report notices"| D10
    P6 -->|"audit entries"| D11

    CLK -->|"reminder trigger"| P7
    D6 -->|"upcoming tasks"| P7
    D10 -->|"pending messages"| P7
    P7 -->|"email"| NP
    NP -->|"delivery status"| P7
    P7 -->|"attempt state"| D10

    ADM -->|"filters, export request"| P8
    D6 -->|"task outcomes"| P8
    D8 -->|"report data"| P8
    D7 -->|"run data"| P8
    P8 -->|"dashboard, analytics, CSV"| ADM
    P8 -->|"export audit"| D11
```

### 6.3 DFD Level 2 — Process 1.0 Authenticate and Manage Access

```mermaid
flowchart LR
    U["Any user"]
    ADM["Administrator"]
    NEW["Invited staff"]
    D1[("D1 Users and Roles")]
    D2[("D2 Sessions")]
    D10[("D10 Notification Outbox")]
    D11[("D11 Audit Log")]

    P11(("1.1<br/>Verify<br/>Credentials"))
    P12(("1.2<br/>Create<br/>Session"))
    P13(("1.3<br/>Validate Session<br/>per Request"))
    P14(("1.4<br/>Invite<br/>Staff"))
    P15(("1.5<br/>Accept<br/>Invitation"))
    P16(("1.6<br/>Change Roles /<br/>Suspend User"))
    P17(("1.7<br/>Log Out"))

    U -->|"email, password"| P11
    D1 -->|"password hash, status"| P11
    P11 -->|"verified user id"| P12
    P11 -->|"failed attempt"| D11
    P12 -->|"token hash, expiry"| D2
    P12 -->|"session cookie"| U
    U -->|"cookie on each request"| P13
    D2 -->|"session"| P13
    D1 -->|"roles, scopes"| P13
    P13 -->|"auth context"| U
    ADM -->|"email, role, area"| P14
    P14 -->|"invitation record"| D1
    P14 -->|"invite email"| D10
    NEW -->|"token, name, password"| P15
    D1 -->|"invitation"| P15
    P15 -->|"new ACTIVE user, role assignment"| D1
    ADM -->|"role or status change"| P16
    P16 -->|"updated roles, status"| D1
    P16 -->|"revoke sessions"| D2
    P16 -->|"privileged change"| D11
    U -->|"logout"| P17
    P17 -->|"revokedAt"| D2
```

### 6.4 DFD Level 2 — Process 3.0 Plan Schedules and Generate Tasks

```mermaid
flowchart LR
    ADM["Administrator"]
    CLK["Scheduler"]
    RES["Resident"]
    D3[("D3 Service Configuration")]
    D5[("D5 Schedule Plans")]
    D6[("D6 Pickup Tasks")]
    D10[("D10 Notification Outbox")]

    P31(("3.1<br/>Define Schedule<br/>Plan"))
    P32(("3.2<br/>Expand<br/>Recurrence"))
    P33(("3.3<br/>Apply Calendar<br/>Exceptions"))
    P34(("3.4<br/>Create Tasks<br/>Idempotently"))
    P35(("3.5<br/>Reschedule /<br/>Cancel Task"))
    P36(("3.6<br/>Publish<br/>Schedule"))

    ADM -->|"area, category, RRULE, window, locations"| P31
    D3 -->|"valid areas, categories, locations"| P31
    P31 -->|"plan, plan locations"| D5
    CLK -->|"daily trigger"| P32
    D5 -->|"active plans"| P32
    P32 -->|"candidate service dates"| P33
    D3 -->|"holidays, shifts"| P33
    P33 -->|"final dates"| P34
    D6 -->|"existing occurrence keys"| P34
    P34 -->|"new pickup tasks"| D6
    ADM -->|"task, new date, reason"| P35
    D6 -->|"original task"| P35
    P35 -->|"canceled task, follow-up task, events"| D6
    P35 -->|"change notice"| D10
    D6 -->|"upcoming tasks for location"| P36
    P36 -->|"schedule view"| RES
```

### 6.5 DFD Level 2 — Process 5.0 Execute Collections

```mermaid
flowchart LR
    COL["Collector"]
    SUP["Supervisor"]
    D1[("D1 Users and Roles")]
    D6[("D6 Pickup Tasks")]
    D7[("D7 Routes")]
    D9[("D9 Attachments")]
    D10[("D10 Notification Outbox")]
    D11[("D11 Audit Log")]

    P51(("5.1<br/>Load Assigned<br/>Runs"))
    P52(("5.2<br/>Start Run /<br/>Task"))
    P53(("5.3<br/>Record Pickup<br/>Outcome"))
    P54(("5.4<br/>Record<br/>Exception"))
    P55(("5.5<br/>Check<br/>Idempotency"))
    P56(("5.6<br/>Close<br/>Run"))
    P57(("5.7<br/>Correct<br/>Outcome"))

    COL -->|"request today's work"| P51
    D1 -->|"team memberships"| P51
    D7 -->|"published runs, stops"| P51
    P51 -->|"run list, stop list"| COL
    COL -->|"start command"| P52
    P52 -->|"run ACTIVE"| D7
    P52 -->|"task IN_PROGRESS, STARTED event"| D6
    COL -->|"outcome, clientEventId"| P55
    D11 -->|"stored keys"| P55
    P55 -->|"new command"| P53
    P55 -->|"replayed result"| COL
    P53 -->|"task COMPLETED, event"| D6
    COL -->|"reason code, photo"| P54
    P54 -->|"task MISSED, EXCEPTION event"| D6
    P54 -->|"evidence"| D9
    P54 -->|"exception alert"| D10
    COL -->|"finish run"| P56
    D6 -->|"stop outcomes"| P56
    P56 -->|"run COMPLETED"| D7
    SUP -->|"correction, reason"| P57
    P57 -->|"CORRECTED event, new status"| D6
    P57 -->|"audit"| D11
```

### 6.6 DFD Level 2 — Process 6.0 Manage Reports

```mermaid
flowchart LR
    RES["Resident"]
    ADM["Administrator / Supervisor"]
    COL["Collector"]
    D1[("D1 Users and Roles")]
    D3[("D3 Service Configuration")]
    D4[("D4 Fleet")]
    D6[("D6 Pickup Tasks")]
    D8[("D8 Reports")]
    D9[("D9 Attachments")]
    D10[("D10 Notification Outbox")]
    D11[("D11 Audit Log")]

    P61(("6.1<br/>Validate and<br/>Submit Report"))
    P62(("6.2<br/>Check<br/>Duplicates"))
    P63(("6.3<br/>Assign<br/>Team"))
    P64(("6.4<br/>Record<br/>Progress"))
    P65(("6.5<br/>Resolve / Reject /<br/>Mark Duplicate"))
    P66(("6.6<br/>Reopen<br/>Report"))
    P67(("6.7<br/>Show Report<br/>Timeline"))

    RES -->|"issue, description, location"| P61
    D1 -->|"resident locations"| P61
    D3 -->|"location, area"| P61
    RES -->|"photo"| P61
    P61 -->|"photo file"| D9
    P61 -->|"candidate report"| P62
    D8 -->|"recent reports at location"| P62
    P62 -->|"report OPEN, CREATED event"| D8
    P62 -->|"possible duplicate hint"| RES
    P62 -->|"receipt notice"| D10
    ADM -->|"team, expectedVersion"| P63
    D4 -->|"active teams"| P63
    P63 -->|"IN_PROGRESS, ASSIGNED event"| D8
    P63 -->|"assignment notice"| D10
    COL -->|"progress note, evidence"| P64
    P64 -->|"COMMENTED event"| D8
    P64 -->|"evidence"| D9
    ADM -->|"resolution code, message, reason"| P65
    D6 -->|"related task outcome"| P65
    P65 -->|"final status, event, link"| D8
    P65 -->|"resolution notice"| D10
    P65 -->|"audit"| D11
    RES -->|"reopen reason"| P66
    ADM -->|"reopen reason"| P66
    P66 -->|"OPEN, REOPENED event"| D8
    D8 -->|"public events only"| P67
    P67 -->|"timeline"| RES
```

---

## 7. Entity relationship diagrams

### 7.1 Overview (all entities)

```mermaid
erDiagram
    ORGANIZATION ||--o{ USER : employs
    ORGANIZATION ||--o{ SERVICE_AREA : operates
    ORGANIZATION ||--o{ WASTE_CATEGORY : defines
    ORGANIZATION ||--o{ TEAM : has
    ORGANIZATION ||--o{ VEHICLE : owns
    ORGANIZATION ||--o{ INVITATION : issues
    USER ||--o{ ROLE_ASSIGNMENT : holds
    SERVICE_AREA |o--o{ ROLE_ASSIGNMENT : scopes
    USER ||--o{ SESSION : opens
    SERVICE_AREA ||--o{ COLLECTION_LOCATION : contains
    SERVICE_AREA ||--o{ SERVICE_CALENDAR_EXCEPTION : has
    USER ||--o{ RESIDENT_LOCATION : uses
    COLLECTION_LOCATION ||--o{ RESIDENT_LOCATION : serves
    TEAM ||--o{ TEAM_MEMBERSHIP : contains
    USER ||--o{ TEAM_MEMBERSHIP : joins
    VEHICLE ||--o{ VEHICLE_CATEGORY_CAPABILITY : supports
    WASTE_CATEGORY ||--o{ VEHICLE_CATEGORY_CAPABILITY : allowed_in
    TEAM |o--o{ RESOURCE_UNAVAILABILITY : blocked_by
    VEHICLE |o--o{ RESOURCE_UNAVAILABILITY : blocked_by
    SERVICE_AREA ||--o{ SCHEDULE_PLAN : schedules
    WASTE_CATEGORY ||--o{ SCHEDULE_PLAN : for
    SCHEDULE_PLAN ||--o{ SCHEDULE_PLAN_LOCATION : covers
    COLLECTION_LOCATION ||--o{ SCHEDULE_PLAN_LOCATION : included_in
    SCHEDULE_PLAN |o--o{ PICKUP_TASK : generates
    COLLECTION_LOCATION ||--o{ PICKUP_TASK : receives
    WASTE_CATEGORY ||--o{ PICKUP_TASK : classifies
    PICKUP_TASK ||--o{ PICKUP_EVENT : records
    USER ||--o{ PICKUP_EVENT : performs
    PICKUP_TASK ||--o{ TASK_FOLLOWUP : original
    PICKUP_TASK ||--o| TASK_FOLLOWUP : followup
    SERVICE_AREA ||--o{ ROUTE_TEMPLATE : has
    ROUTE_TEMPLATE ||--o{ ROUTE_TEMPLATE_STOP : orders
    COLLECTION_LOCATION ||--o{ ROUTE_TEMPLATE_STOP : visited_by
    ROUTE_TEMPLATE |o--o{ ROUTE_RUN : instantiates
    SERVICE_AREA ||--o{ ROUTE_RUN : runs_in
    TEAM |o--o{ ROUTE_RUN : executes
    VEHICLE |o--o{ ROUTE_RUN : carries
    ROUTE_RUN ||--o{ ROUTE_RUN_STOP : orders
    PICKUP_TASK ||--o{ ROUTE_RUN_STOP : assigned_through
    ROUTE_RUN |o--o{ PICKUP_EVENT : authorizes
    USER ||--o{ REPORT : submits
    SERVICE_AREA ||--o{ REPORT : located_in
    COLLECTION_LOCATION |o--o{ REPORT : concerns
    PICKUP_TASK |o--o{ REPORT : related_to
    TEAM |o--o{ REPORT : assigned_to
    REPORT ||--o{ REPORT_EVENT : records
    USER ||--o{ REPORT_EVENT : acts
    REPORT ||--o{ REPORT_LINK : primary
    REPORT ||--o{ REPORT_LINK : related
    REPORT |o--o{ ATTACHMENT : has
    PICKUP_EVENT |o--o{ ATTACHMENT : has
    USER ||--o{ ATTACHMENT : uploads
    USER ||--o{ NOTIFICATION_PREFERENCE : sets
    USER ||--o{ NOTIFICATION_OUTBOX : receives
    USER |o--o{ AUDIT_EVENT : causes
    USER ||--o{ EXPORT_JOB : requests
```

### 7.2 Identity and configuration (with attributes)

```mermaid
erDiagram
    ORGANIZATION {
        uuid id PK
        varchar name
        varchar time_zone
        boolean active
    }
    USER {
        uuid id PK
        uuid organization_id FK
        varchar display_name
        varchar email UK "unique per organization"
        varchar phone
        text password_hash
        enum status "INVITED ACTIVE SUSPENDED"
        int version
    }
    ROLE_ASSIGNMENT {
        uuid id PK
        uuid user_id FK
        enum role "RESIDENT COLLECTOR SUPERVISOR ADMIN"
        enum scope_kind "ORGANIZATION SERVICE_AREA"
        uuid service_area_id FK
        timestamptz effective_from
        timestamptz effective_until
    }
    SESSION {
        uuid id PK
        uuid user_id FK
        char token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }
    INVITATION {
        uuid id PK
        uuid organization_id FK
        varchar email
        enum role
        uuid service_area_id FK
        char token_hash UK
        timestamptz expires_at
        timestamptz accepted_at
        uuid invited_by_id FK
    }
    SERVICE_AREA {
        uuid id PK
        uuid organization_id FK
        varchar code UK
        varchar name
        varchar time_zone
        jsonb boundary_geojson
        boolean active
    }
    WASTE_CATEGORY {
        uuid id PK
        uuid organization_id FK
        varchar code UK
        varchar name
        text handling_notes
        boolean active
    }
    COLLECTION_LOCATION {
        uuid id PK
        uuid service_area_id FK
        varchar display_name
        varchar address_line
        decimal latitude
        decimal longitude
        text access_notes
        boolean active
    }
    RESIDENT_LOCATION {
        uuid user_id PK,FK
        uuid location_id PK,FK
        varchar relationship
        timestamptz verified_at
        boolean active
    }
    SERVICE_CALENDAR_EXCEPTION {
        uuid id PK
        uuid service_area_id FK
        uuid category_id FK
        date service_date
        enum rule "NO_SERVICE SHIFT"
        date shift_to_date
        varchar reason
    }
    ORGANIZATION ||--o{ USER : employs
    ORGANIZATION ||--o{ SERVICE_AREA : operates
    ORGANIZATION ||--o{ WASTE_CATEGORY : defines
    ORGANIZATION ||--o{ INVITATION : issues
    USER ||--o{ ROLE_ASSIGNMENT : holds
    SERVICE_AREA |o--o{ ROLE_ASSIGNMENT : scopes
    USER ||--o{ SESSION : opens
    USER ||--o{ INVITATION : sends
    SERVICE_AREA ||--o{ COLLECTION_LOCATION : contains
    USER ||--o{ RESIDENT_LOCATION : uses
    COLLECTION_LOCATION ||--o{ RESIDENT_LOCATION : serves
    SERVICE_AREA ||--o{ SERVICE_CALENDAR_EXCEPTION : has
    WASTE_CATEGORY |o--o{ SERVICE_CALENDAR_EXCEPTION : affects
```

### 7.3 Fleet, scheduling and routes (with attributes)

```mermaid
erDiagram
    TEAM {
        uuid id PK
        uuid organization_id FK
        varchar code UK
        varchar name
        boolean active
    }
    TEAM_MEMBERSHIP {
        uuid id PK
        uuid team_id FK
        uuid user_id FK
        enum membership_role "LEAD MEMBER"
        timestamptz starts_at
        timestamptz ends_at
    }
    VEHICLE {
        uuid id PK
        uuid organization_id FK
        varchar code UK
        varchar registration_no
        decimal capacity_kg
        enum status "AVAILABLE IN_SERVICE MAINTENANCE RETIRED"
        int version
    }
    VEHICLE_CATEGORY_CAPABILITY {
        uuid vehicle_id PK,FK
        uuid category_id PK,FK
    }
    RESOURCE_UNAVAILABILITY {
        uuid id PK
        uuid team_id FK
        uuid vehicle_id FK
        timestamptz starts_at
        timestamptz ends_at
        varchar reason
    }
    SCHEDULE_PLAN {
        uuid id PK
        uuid service_area_id FK
        uuid category_id FK
        varchar name
        varchar recurrence_rule "RRULE"
        date effective_from
        date effective_until
        time window_start
        time window_end
        boolean active
        int version
    }
    SCHEDULE_PLAN_LOCATION {
        uuid plan_id PK,FK
        uuid location_id PK,FK
    }
    PICKUP_TASK {
        uuid id PK
        varchar reference UK "T-000123"
        uuid plan_id FK
        uuid location_id FK
        uuid category_id FK
        date service_date
        varchar occurrence_key UK
        timestamptz planned_window_start
        timestamptz planned_window_end
        enum status "SCHEDULED IN_PROGRESS COMPLETED MISSED CANCELED"
        timestamptz completed_at
        uuid completed_by_id FK
        decimal weight_kg
        int version
    }
    PICKUP_EVENT {
        uuid id PK
        uuid task_id FK
        uuid actor_id FK
        uuid route_run_id FK
        enum event_type
        varchar reason_code
        text note
        varchar client_event_id UK
        timestamptz occurred_at
        timestamptz received_at
    }
    TASK_FOLLOWUP {
        uuid id PK
        uuid original_task_id FK
        uuid followup_task_id FK,UK
        varchar reason
    }
    ROUTE_TEMPLATE {
        uuid id PK
        uuid organization_id FK
        uuid service_area_id FK
        varchar code UK
        varchar name
        boolean active
    }
    ROUTE_TEMPLATE_STOP {
        uuid id PK
        uuid template_id FK
        uuid location_id FK
        int sequence_number
        int expected_service_minutes
    }
    ROUTE_RUN {
        uuid id PK
        varchar reference UK "RUN-000045"
        uuid template_id FK
        uuid service_area_id FK
        date service_date
        timestamptz starts_at
        timestamptz ends_at
        uuid team_id FK
        uuid vehicle_id FK
        enum status "DRAFT PUBLISHED ACTIVE COMPLETED CANCELED"
        int revision
        int version
    }
    ROUTE_RUN_STOP {
        uuid id PK
        uuid run_id FK
        uuid pickup_task_id FK
        int sequence_number
        timestamptz planned_arrival_at
        boolean active
    }
    TEAM ||--o{ TEAM_MEMBERSHIP : contains
    VEHICLE ||--o{ VEHICLE_CATEGORY_CAPABILITY : supports
    TEAM |o--o{ RESOURCE_UNAVAILABILITY : blocked_by
    VEHICLE |o--o{ RESOURCE_UNAVAILABILITY : blocked_by
    SCHEDULE_PLAN ||--o{ SCHEDULE_PLAN_LOCATION : covers
    SCHEDULE_PLAN |o--o{ PICKUP_TASK : generates
    PICKUP_TASK ||--o{ PICKUP_EVENT : records
    PICKUP_TASK ||--o{ TASK_FOLLOWUP : original
    PICKUP_TASK ||--o| TASK_FOLLOWUP : followup
    ROUTE_TEMPLATE ||--o{ ROUTE_TEMPLATE_STOP : orders
    ROUTE_TEMPLATE |o--o{ ROUTE_RUN : instantiates
    TEAM |o--o{ ROUTE_RUN : executes
    VEHICLE |o--o{ ROUTE_RUN : carries
    ROUTE_RUN ||--o{ ROUTE_RUN_STOP : orders
    PICKUP_TASK ||--o{ ROUTE_RUN_STOP : assigned_through
    ROUTE_RUN |o--o{ PICKUP_EVENT : authorizes
```

### 7.4 Reports, notifications and audit (with attributes)

```mermaid
erDiagram
    REPORT {
        uuid id PK
        varchar reference UK "R-001043"
        uuid organization_id FK
        uuid service_area_id FK
        uuid location_id FK
        uuid reporter_id FK
        enum issue_code "MISSED_PICKUP OVERFLOWING_BIN DAMAGED_BIN ILLEGAL_DUMPING OTHER"
        varchar description
        uuid related_task_id FK
        uuid assigned_team_id FK
        enum status "OPEN IN_PROGRESS RESOLVED REJECTED DUPLICATE"
        enum priority "LOW NORMAL HIGH"
        timestamptz resolved_at
        varchar resolution_code
        text public_resolution
        int version
    }
    REPORT_EVENT {
        uuid id PK
        uuid report_id FK
        uuid actor_id FK
        enum event_type
        enum previous_status
        enum next_status
        text public_message
        text internal_note
        timestamptz created_at
    }
    REPORT_LINK {
        uuid primary_report_id PK,FK
        uuid related_report_id PK,FK
        enum relation_type "DUPLICATE RELATED"
    }
    ATTACHMENT {
        uuid id PK
        uuid organization_id FK
        uuid report_id FK
        uuid pickup_event_id FK
        varchar storage_key UK
        varchar original_name
        varchar mime_type
        int size_bytes
        char checksum_sha256
        enum scan_status "PENDING CLEAN QUARANTINED"
        uuid created_by_id FK
    }
    NOTIFICATION_PREFERENCE {
        uuid user_id PK,FK
        enum channel PK "EMAIL SMS IN_APP"
        varchar event_type PK
        boolean enabled
    }
    NOTIFICATION_OUTBOX {
        uuid id PK
        varchar event_type
        uuid recipient_id FK
        enum channel
        varchar template_code
        jsonb payload
        varchar delivery_key UK
        enum state "PENDING PROCESSING SENT FAILED DEAD"
        int attempts
        timestamptz next_attempt_at
        timestamptz locked_until
    }
    AUDIT_EVENT {
        uuid id PK
        uuid organization_id FK
        uuid actor_id FK
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb change_summary
        varchar request_id
        timestamptz occurred_at
    }
    IDEMPOTENCY_RECORD {
        uuid id PK
        uuid actor_id
        varchar scope
        varchar key
        char request_hash
        int response_status
        jsonb response_body
        timestamptz expires_at
    }
    EXPORT_JOB {
        uuid id PK
        uuid requested_by_id FK
        varchar export_type
        jsonb filters
        enum state "QUEUED RUNNING READY FAILED EXPIRED"
        varchar storage_key
        timestamptz expires_at
    }
    REPORT ||--o{ REPORT_EVENT : records
    REPORT ||--o{ REPORT_LINK : primary
    REPORT ||--o{ REPORT_LINK : related
    REPORT |o--o{ ATTACHMENT : has
```

---

## 8. Database schema (data dictionary)

Conventions: UUID primary keys; human references (`R-001043`) are separate unique columns; all timestamps are `timestamptz` (UTC); service dates are `date` interpreted in the area's time zone; mutable rows have `version`, `created_at`, `updated_at`; names are snake_case in the database and camelCase in TypeScript.

| # | Table | Key columns | Important constraints |
| --- | --- | --- | --- |
| 1 | `organizations` | id, name, time_zone, active | — |
| 2 | `users` | id, organization_id, display_name, email, phone, password_hash, status, last_login_at, version | UNIQUE(organization_id, email); email stored lowercase |
| 3 | `role_assignments` | id, user_id, role, scope_kind, service_area_id, effective_from, effective_until | CHECK scope_kind = SERVICE_AREA ⇔ service_area_id NOT NULL |
| 4 | `sessions` | id, user_id, token_hash, expires_at, revoked_at, ip_address, user_agent | UNIQUE(token_hash); ON DELETE CASCADE from users |
| 5 | `invitations` | id, organization_id, email, role, service_area_id, token_hash, expires_at, accepted_at, invited_by_id | UNIQUE(token_hash) |
| 6 | `service_areas` | id, organization_id, code, name, time_zone, boundary_geojson, active, version | UNIQUE(organization_id, code) |
| 7 | `waste_categories` | id, organization_id, code, name, handling_notes, active | UNIQUE(organization_id, code) |
| 8 | `collection_locations` | id, service_area_id, display_name, address_line, latitude, longitude, access_notes, active, version | CHECK latitude −90..90, longitude −180..180 |
| 9 | `resident_locations` | user_id, location_id, relationship, verified_at, active | PK(user_id, location_id) |
| 10 | `service_calendar_exceptions` | id, service_area_id, category_id, service_date, rule, shift_to_date, reason | CHECK rule = SHIFT ⇔ shift_to_date NOT NULL |
| 11 | `teams` | id, organization_id, code, name, active | UNIQUE(organization_id, code) |
| 12 | `team_memberships` | id, team_id, user_id, membership_role, starts_at, ends_at | INDEX(team_id), INDEX(user_id) |
| 13 | `vehicles` | id, organization_id, code, registration_no, capacity_kg, status, version | UNIQUE(organization_id, code) |
| 14 | `vehicle_category_capabilities` | vehicle_id, category_id | PK(vehicle_id, category_id) |
| 15 | `resource_unavailability` | id, team_id, vehicle_id, starts_at, ends_at, reason | CHECK exactly one of team_id / vehicle_id; ends_at > starts_at |
| 16 | `schedule_plans` | id, service_area_id, category_id, name, recurrence_rule, effective_from, effective_until, window_start, window_end, active, version | CHECK window_end > window_start |
| 17 | `schedule_plan_locations` | plan_id, location_id | PK(plan_id, location_id) |
| 18 | `pickup_tasks` | id, reference, plan_id, location_id, category_id, service_date, occurrence_key, planned_window_start, planned_window_end, status, completed_at, completed_by_id, weight_kg, version | UNIQUE(reference), UNIQUE(occurrence_key); INDEX(service_date, status) |
| 19 | `pickup_events` | id, task_id, actor_id, route_run_id, event_type, reason_code, note, client_event_id, occurred_at, received_at | UNIQUE(client_event_id); append-only |
| 20 | `task_followups` | id, original_task_id, followup_task_id, reason | UNIQUE(followup_task_id) |
| 21 | `route_templates` | id, organization_id, service_area_id, code, name, active, version | UNIQUE(organization_id, code) |
| 22 | `route_template_stops` | id, template_id, location_id, sequence_number, expected_service_minutes | UNIQUE(template_id, sequence_number) |
| 23 | `route_runs` | id, reference, template_id, service_area_id, service_date, starts_at, ends_at, team_id, vehicle_id, status, revision, published_at, version | EXCLUDE overlapping vehicle/team windows when PUBLISHED/ACTIVE |
| 24 | `route_run_stops` | id, run_id, pickup_task_id, sequence_number, planned_arrival_at, active | UNIQUE(run_id, sequence_number); partial UNIQUE(pickup_task_id) WHERE active |
| 25 | `reports` | id, reference, organization_id, service_area_id, location_id, reporter_id, issue_code, description, related_task_id, assigned_team_id, status, priority, resolved_at, resolution_code, public_resolution, version | INDEX(organization_id, service_area_id, status, created_at) |
| 26 | `report_events` | id, report_id, actor_id, event_type, previous_status, next_status, public_message, internal_note, created_at | Append-only; INDEX(report_id, created_at) |
| 27 | `report_links` | primary_report_id, related_report_id, relation_type | PK(both); CHECK primary ≠ related |
| 28 | `attachments` | id, organization_id, report_id, pickup_event_id, storage_key, original_name, mime_type, size_bytes, checksum_sha256, scan_status, created_by_id | CHECK exactly one owner; size ≤ 5 MB |
| 29 | `notification_preferences` | user_id, channel, event_type, enabled | PK(user_id, channel, event_type) |
| 30 | `notification_outbox` | id, event_type, recipient_id, channel, template_code, payload, delivery_key, state, attempts, next_attempt_at, locked_until, last_error, sent_at | UNIQUE(delivery_key); INDEX(state, next_attempt_at) |
| 31 | `audit_events` | id, organization_id, actor_id, action, entity_type, entity_id, change_summary, request_id, ip_address, occurred_at | Append-only; INDEX(entity_type, entity_id) |
| 32 | `idempotency_records` | id, actor_id, scope, key, request_hash, response_status, response_body, expires_at | UNIQUE(actor_id, scope, key) |
| 33 | `export_jobs` | id, requested_by_id, export_type, filters, state, storage_key, row_count, expires_at, finished_at | — |

### 8.1 Mapping from the current frontend models

| `admin-portal/src/data.ts` model | Becomes |
| --- | --- |
| `Report` (id, issue, area, date, status, team) | `reports` + `report_events`; `issue` → `issue_code`; `area` → `service_area_id`; `team` → `assigned_team_id` |
| `Collection` (id, area, waste, team, status, date) | `schedule_plans` (recurring) + `pickup_tasks` (dated); `Delayed` becomes an EXCEPTION event, not a status |
| `WasteRoute` (id, area, stops, completed, vehicle, team, status, optimized) | `route_templates` + `route_runs` + `route_run_stops`; `stops`/`completed` are counted, not stored |
| `User` (id, name, role, area, status) | `users` + `role_assignments`; "Team 02" user becomes a `teams` row with memberships |
| `Settings` (areas, categories string, reminders, access) | `service_areas`, `waste_categories`, `notification_preferences`; the "Role-based access" toggle is removed |

---

## 9. ORM: Prisma schema

Save as `backend/prisma/schema.prisma`. Written for **Prisma ORM 6.x** and PostgreSQL.

```prisma
// SmartWaste — Prisma schema (Phase 1)

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ───────────── Enums ─────────────

enum UserStatus {
  INVITED
  ACTIVE
  SUSPENDED
}

enum RoleCode {
  RESIDENT
  COLLECTOR
  SUPERVISOR
  ADMIN
}

enum ScopeKind {
  ORGANIZATION
  SERVICE_AREA
}

enum CalendarRule {
  NO_SERVICE
  SHIFT
}

enum MembershipRole {
  LEAD
  MEMBER
}

enum VehicleStatus {
  AVAILABLE
  IN_SERVICE
  MAINTENANCE
  RETIRED
}

enum TaskStatus {
  SCHEDULED
  IN_PROGRESS
  COMPLETED
  MISSED
  CANCELED
}

enum PickupEventType {
  CREATED
  STARTED
  COMPLETED
  EXCEPTION
  MISSED
  CANCELED
  RESCHEDULED
  CORRECTED
}

enum RouteRunStatus {
  DRAFT
  PUBLISHED
  ACTIVE
  COMPLETED
  CANCELED
}

enum IssueCode {
  MISSED_PICKUP
  OVERFLOWING_BIN
  DAMAGED_BIN
  ILLEGAL_DUMPING
  OTHER
}

enum ReportStatus {
  OPEN
  IN_PROGRESS
  RESOLVED
  REJECTED
  DUPLICATE
}

enum ReportEventType {
  CREATED
  ASSIGNED
  UNASSIGNED
  COMMENTED
  RESOLVED
  REJECTED
  MARKED_DUPLICATE
  REOPENED
}

enum Priority {
  LOW
  NORMAL
  HIGH
}

enum LinkType {
  DUPLICATE
  RELATED
}

enum ScanStatus {
  PENDING
  CLEAN
  QUARANTINED
}

enum NotificationChannel {
  EMAIL
  SMS
  IN_APP
}

enum OutboxState {
  PENDING
  PROCESSING
  SENT
  FAILED
  DEAD
}

enum ExportState {
  QUEUED
  RUNNING
  READY
  FAILED
  EXPIRED
}

// ───────────── Identity and configuration ─────────────

model Organization {
  id        String   @id @default(uuid()) @db.Uuid
  name      String   @db.VarChar(120)
  timeZone  String   @default("Asia/Kathmandu") @map("time_zone") @db.VarChar(64)
  active    Boolean  @default(true)
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  users           User[]
  invitations     Invitation[]
  serviceAreas    ServiceArea[]
  wasteCategories WasteCategory[]
  teams           Team[]
  vehicles        Vehicle[]
  routeTemplates  RouteTemplate[]
  reports         Report[]
  attachments     Attachment[]
  auditEvents     AuditEvent[]

  @@map("organizations")
}

model User {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @map("organization_id") @db.Uuid
  displayName    String     @map("display_name") @db.VarChar(120)
  email          String     @db.VarChar(254)
  phone          String?    @db.VarChar(20)
  passwordHash   String?    @map("password_hash")
  status         UserStatus @default(INVITED)
  lastLoginAt    DateTime?  @map("last_login_at") @db.Timestamptz(6)
  version        Int        @default(1)
  createdAt      DateTime   @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime   @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization      Organization             @relation(fields: [organizationId], references: [id])
  roleAssignments   RoleAssignment[]
  sessions          Session[]
  invitationsSent   Invitation[]             @relation("InvitationInvitedBy")
  residentLocations ResidentLocation[]
  teamMemberships   TeamMembership[]
  tasksCompleted    PickupTask[]             @relation("TaskCompletedBy")
  pickupEvents      PickupEvent[]
  reportsSubmitted  Report[]                 @relation("ReportReporter")
  reportEvents      ReportEvent[]
  attachments       Attachment[]
  notificationPrefs NotificationPreference[]
  notifications     NotificationOutbox[]
  auditEvents       AuditEvent[]
  exportJobs        ExportJob[]

  @@unique([organizationId, email])
  @@map("users")
}

model RoleAssignment {
  id             String    @id @default(uuid()) @db.Uuid
  userId         String    @map("user_id") @db.Uuid
  role           RoleCode
  scopeKind      ScopeKind @map("scope_kind")
  serviceAreaId  String?   @map("service_area_id") @db.Uuid
  effectiveFrom  DateTime  @default(now()) @map("effective_from") @db.Timestamptz(6)
  effectiveUntil DateTime? @map("effective_until") @db.Timestamptz(6)
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  user        User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  serviceArea ServiceArea? @relation(fields: [serviceAreaId], references: [id])

  @@index([userId])
  @@map("role_assignments")
}

model Session {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  tokenHash String    @unique @map("token_hash") @db.Char(64)
  expiresAt DateTime  @map("expires_at") @db.Timestamptz(6)
  revokedAt DateTime? @map("revoked_at") @db.Timestamptz(6)
  ipAddress String?   @map("ip_address") @db.VarChar(45)
  userAgent String?   @map("user_agent") @db.VarChar(255)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("sessions")
}

model Invitation {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  email          String    @db.VarChar(254)
  role           RoleCode
  serviceAreaId  String?   @map("service_area_id") @db.Uuid
  tokenHash      String    @unique @map("token_hash") @db.Char(64)
  expiresAt      DateTime  @map("expires_at") @db.Timestamptz(6)
  acceptedAt     DateTime? @map("accepted_at") @db.Timestamptz(6)
  invitedById    String    @map("invited_by_id") @db.Uuid
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])
  serviceArea  ServiceArea? @relation(fields: [serviceAreaId], references: [id])
  invitedBy    User         @relation("InvitationInvitedBy", fields: [invitedById], references: [id])

  @@map("invitations")
}

model ServiceArea {
  id              String   @id @default(uuid()) @db.Uuid
  organizationId  String   @map("organization_id") @db.Uuid
  code            String   @db.VarChar(20)
  name            String   @db.VarChar(80)
  timeZone        String   @default("Asia/Kathmandu") @map("time_zone") @db.VarChar(64)
  boundaryGeoJson Json?    @map("boundary_geojson")
  active          Boolean  @default(true)
  version         Int      @default(1)
  createdAt       DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization       Organization                @relation(fields: [organizationId], references: [id])
  roleAssignments    RoleAssignment[]
  invitations        Invitation[]
  locations          CollectionLocation[]
  calendarExceptions ServiceCalendarException[]
  schedulePlans      SchedulePlan[]
  routeTemplates     RouteTemplate[]
  routeRuns          RouteRun[]
  reports            Report[]

  @@unique([organizationId, code])
  @@map("service_areas")
}

model WasteCategory {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  code           String   @db.VarChar(30)
  name           String   @db.VarChar(80)
  handlingNotes  String?  @map("handling_notes")
  active         Boolean  @default(true)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization        Organization                @relation(fields: [organizationId], references: [id])
  vehicleCapabilities VehicleCategoryCapability[]
  schedulePlans       SchedulePlan[]
  pickupTasks         PickupTask[]
  calendarExceptions  ServiceCalendarException[]

  @@unique([organizationId, code])
  @@map("waste_categories")
}

model CollectionLocation {
  id            String   @id @default(uuid()) @db.Uuid
  serviceAreaId String   @map("service_area_id") @db.Uuid
  displayName   String   @map("display_name") @db.VarChar(120)
  addressLine   String   @map("address_line") @db.VarChar(255)
  latitude      Decimal? @db.Decimal(9, 6)
  longitude     Decimal? @db.Decimal(9, 6)
  accessNotes   String?  @map("access_notes")
  active        Boolean  @default(true)
  version       Int      @default(1)
  createdAt     DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  serviceArea   ServiceArea            @relation(fields: [serviceAreaId], references: [id])
  residents     ResidentLocation[]
  planLocations SchedulePlanLocation[]
  templateStops RouteTemplateStop[]
  pickupTasks   PickupTask[]
  reports       Report[]

  @@index([serviceAreaId])
  @@map("collection_locations")
}

model ResidentLocation {
  userId       String    @map("user_id") @db.Uuid
  locationId   String    @map("location_id") @db.Uuid
  relationship String    @default("RESIDENT") @db.VarChar(20)
  verifiedAt   DateTime? @map("verified_at") @db.Timestamptz(6)
  active       Boolean   @default(true)
  createdAt    DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  user     User               @relation(fields: [userId], references: [id])
  location CollectionLocation @relation(fields: [locationId], references: [id])

  @@id([userId, locationId])
  @@map("resident_locations")
}

model ServiceCalendarException {
  id            String       @id @default(uuid()) @db.Uuid
  serviceAreaId String       @map("service_area_id") @db.Uuid
  categoryId    String?      @map("category_id") @db.Uuid
  serviceDate   DateTime     @map("service_date") @db.Date
  rule          CalendarRule
  shiftToDate   DateTime?    @map("shift_to_date") @db.Date
  reason        String       @db.VarChar(200)
  createdAt     DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)

  serviceArea ServiceArea    @relation(fields: [serviceAreaId], references: [id])
  category    WasteCategory? @relation(fields: [categoryId], references: [id])

  @@index([serviceAreaId, serviceDate])
  @@map("service_calendar_exceptions")
}

// ───────────── Workforce and fleet ─────────────

model Team {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  code           String   @db.VarChar(20)
  name           String   @db.VarChar(80)
  active         Boolean  @default(true)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization    Organization             @relation(fields: [organizationId], references: [id])
  memberships     TeamMembership[]
  routeRuns       RouteRun[]
  reportsAssigned Report[]
  unavailability  ResourceUnavailability[]

  @@unique([organizationId, code])
  @@map("teams")
}

model TeamMembership {
  id             String         @id @default(uuid()) @db.Uuid
  teamId         String         @map("team_id") @db.Uuid
  userId         String         @map("user_id") @db.Uuid
  membershipRole MembershipRole @default(MEMBER) @map("membership_role")
  startsAt       DateTime       @default(now()) @map("starts_at") @db.Timestamptz(6)
  endsAt         DateTime?      @map("ends_at") @db.Timestamptz(6)

  team Team @relation(fields: [teamId], references: [id])
  user User @relation(fields: [userId], references: [id])

  @@index([teamId])
  @@index([userId])
  @@map("team_memberships")
}

model Vehicle {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String        @map("organization_id") @db.Uuid
  code           String        @db.VarChar(20)
  registrationNo String?       @map("registration_no") @db.VarChar(30)
  capacityKg     Decimal?      @map("capacity_kg") @db.Decimal(8, 2)
  status         VehicleStatus @default(AVAILABLE)
  version        Int           @default(1)
  createdAt      DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime      @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization   Organization                @relation(fields: [organizationId], references: [id])
  capabilities   VehicleCategoryCapability[]
  routeRuns      RouteRun[]
  unavailability ResourceUnavailability[]

  @@unique([organizationId, code])
  @@map("vehicles")
}

model VehicleCategoryCapability {
  vehicleId  String @map("vehicle_id") @db.Uuid
  categoryId String @map("category_id") @db.Uuid

  vehicle  Vehicle       @relation(fields: [vehicleId], references: [id], onDelete: Cascade)
  category WasteCategory @relation(fields: [categoryId], references: [id])

  @@id([vehicleId, categoryId])
  @@map("vehicle_category_capabilities")
}

model ResourceUnavailability {
  id        String   @id @default(uuid()) @db.Uuid
  teamId    String?  @map("team_id") @db.Uuid
  vehicleId String?  @map("vehicle_id") @db.Uuid
  startsAt  DateTime @map("starts_at") @db.Timestamptz(6)
  endsAt    DateTime @map("ends_at") @db.Timestamptz(6)
  reason    String   @db.VarChar(200)
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  team    Team?    @relation(fields: [teamId], references: [id])
  vehicle Vehicle? @relation(fields: [vehicleId], references: [id])

  @@index([teamId, startsAt])
  @@index([vehicleId, startsAt])
  @@map("resource_unavailability")
}

// ───────────── Scheduling and execution ─────────────

model SchedulePlan {
  id             String    @id @default(uuid()) @db.Uuid
  serviceAreaId  String    @map("service_area_id") @db.Uuid
  categoryId     String    @map("category_id") @db.Uuid
  name           String    @db.VarChar(120)
  recurrenceRule String    @map("recurrence_rule") @db.VarChar(255) // e.g. FREQ=WEEKLY;BYDAY=MO,TH
  effectiveFrom  DateTime  @map("effective_from") @db.Date
  effectiveUntil DateTime? @map("effective_until") @db.Date
  windowStart    DateTime  @map("window_start") @db.Time(0)
  windowEnd      DateTime  @map("window_end") @db.Time(0)
  active         Boolean   @default(true)
  version        Int       @default(1)
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime  @updatedAt @map("updated_at") @db.Timestamptz(6)

  serviceArea ServiceArea            @relation(fields: [serviceAreaId], references: [id])
  category    WasteCategory          @relation(fields: [categoryId], references: [id])
  locations   SchedulePlanLocation[]
  tasks       PickupTask[]

  @@index([serviceAreaId, active])
  @@map("schedule_plans")
}

model SchedulePlanLocation {
  planId     String @map("plan_id") @db.Uuid
  locationId String @map("location_id") @db.Uuid

  plan     SchedulePlan       @relation(fields: [planId], references: [id], onDelete: Cascade)
  location CollectionLocation @relation(fields: [locationId], references: [id])

  @@id([planId, locationId])
  @@map("schedule_plan_locations")
}

model PickupTask {
  id                 String     @id @default(uuid()) @db.Uuid
  // Filled by a DB default from a sequence, see §10
  reference          String     @unique @default(dbgenerated("('T-' || lpad(nextval('pickup_task_ref_seq')::text, 6, '0'))")) @db.VarChar(20)
  planId             String?    @map("plan_id") @db.Uuid
  locationId         String     @map("location_id") @db.Uuid
  categoryId         String     @map("category_id") @db.Uuid
  serviceDate        DateTime   @map("service_date") @db.Date
  occurrenceKey      String     @unique @map("occurrence_key") @db.VarChar(160)
  plannedWindowStart DateTime   @map("planned_window_start") @db.Timestamptz(6)
  plannedWindowEnd   DateTime   @map("planned_window_end") @db.Timestamptz(6)
  status             TaskStatus @default(SCHEDULED)
  completedAt        DateTime?  @map("completed_at") @db.Timestamptz(6)
  completedById      String?    @map("completed_by_id") @db.Uuid
  weightKg           Decimal?   @map("weight_kg") @db.Decimal(8, 2)
  version            Int        @default(1)
  createdAt          DateTime   @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt          DateTime   @updatedAt @map("updated_at") @db.Timestamptz(6)

  plan             SchedulePlan?      @relation(fields: [planId], references: [id])
  location         CollectionLocation @relation(fields: [locationId], references: [id])
  category         WasteCategory      @relation(fields: [categoryId], references: [id])
  completedBy      User?              @relation("TaskCompletedBy", fields: [completedById], references: [id])
  events           PickupEvent[]
  runStops         RouteRunStop[]
  reports          Report[]
  followupsCreated TaskFollowup[]     @relation("FollowupOriginal")
  followupOf       TaskFollowup?      @relation("FollowupNew")

  @@index([serviceDate, status])
  @@index([locationId, serviceDate])
  @@map("pickup_tasks")
}

model PickupEvent {
  id            String          @id @default(uuid()) @db.Uuid
  taskId        String          @map("task_id") @db.Uuid
  actorId       String          @map("actor_id") @db.Uuid
  routeRunId    String?         @map("route_run_id") @db.Uuid
  eventType     PickupEventType @map("event_type")
  reasonCode    String?         @map("reason_code") @db.VarChar(50)
  note          String?         @db.VarChar(1000)
  clientEventId String?         @unique @map("client_event_id") @db.VarChar(100)
  occurredAt    DateTime        @map("occurred_at") @db.Timestamptz(6)
  receivedAt    DateTime        @default(now()) @map("received_at") @db.Timestamptz(6)

  task        PickupTask   @relation(fields: [taskId], references: [id])
  actor       User         @relation(fields: [actorId], references: [id])
  routeRun    RouteRun?    @relation(fields: [routeRunId], references: [id])
  attachments Attachment[]

  @@index([taskId, occurredAt])
  @@map("pickup_events")
}

model TaskFollowup {
  id             String   @id @default(uuid()) @db.Uuid
  originalTaskId String   @map("original_task_id") @db.Uuid
  followupTaskId String   @unique @map("followup_task_id") @db.Uuid
  reason         String   @db.VarChar(200)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  originalTask PickupTask @relation("FollowupOriginal", fields: [originalTaskId], references: [id])
  followupTask PickupTask @relation("FollowupNew", fields: [followupTaskId], references: [id])

  @@map("task_followups")
}

// ───────────── Routes ─────────────

model RouteTemplate {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  serviceAreaId  String   @map("service_area_id") @db.Uuid
  code           String   @db.VarChar(20)
  name           String   @db.VarChar(120)
  active         Boolean  @default(true)
  version        Int      @default(1)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization Organization        @relation(fields: [organizationId], references: [id])
  serviceArea  ServiceArea         @relation(fields: [serviceAreaId], references: [id])
  stops        RouteTemplateStop[]
  runs         RouteRun[]

  @@unique([organizationId, code])
  @@map("route_templates")
}

model RouteTemplateStop {
  id                     String @id @default(uuid()) @db.Uuid
  templateId             String @map("template_id") @db.Uuid
  locationId             String @map("location_id") @db.Uuid
  sequenceNumber         Int    @map("sequence_number")
  expectedServiceMinutes Int    @default(5) @map("expected_service_minutes")

  template RouteTemplate      @relation(fields: [templateId], references: [id], onDelete: Cascade)
  location CollectionLocation @relation(fields: [locationId], references: [id])

  @@unique([templateId, sequenceNumber])
  @@map("route_template_stops")
}

model RouteRun {
  id            String         @id @default(uuid()) @db.Uuid
  reference     String         @unique @default(dbgenerated("('RUN-' || lpad(nextval('route_run_ref_seq')::text, 6, '0'))")) @db.VarChar(20)
  templateId    String?        @map("template_id") @db.Uuid
  serviceAreaId String         @map("service_area_id") @db.Uuid
  serviceDate   DateTime       @map("service_date") @db.Date
  startsAt      DateTime       @map("starts_at") @db.Timestamptz(6)
  endsAt        DateTime       @map("ends_at") @db.Timestamptz(6)
  teamId        String?        @map("team_id") @db.Uuid
  vehicleId     String?        @map("vehicle_id") @db.Uuid
  status        RouteRunStatus @default(DRAFT)
  revision      Int            @default(0)
  publishedAt   DateTime?      @map("published_at") @db.Timestamptz(6)
  version       Int            @default(1)
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime       @updatedAt @map("updated_at") @db.Timestamptz(6)

  template     RouteTemplate? @relation(fields: [templateId], references: [id])
  serviceArea  ServiceArea    @relation(fields: [serviceAreaId], references: [id])
  team         Team?          @relation(fields: [teamId], references: [id])
  vehicle      Vehicle?       @relation(fields: [vehicleId], references: [id])
  stops        RouteRunStop[]
  pickupEvents PickupEvent[]

  @@index([serviceDate, status])
  @@index([teamId])
  @@index([vehicleId])
  @@map("route_runs")
}

model RouteRunStop {
  id               String    @id @default(uuid()) @db.Uuid
  runId            String    @map("run_id") @db.Uuid
  pickupTaskId     String    @map("pickup_task_id") @db.Uuid
  sequenceNumber   Int       @map("sequence_number")
  plannedArrivalAt DateTime? @map("planned_arrival_at") @db.Timestamptz(6)
  active           Boolean   @default(true)

  run        RouteRun   @relation(fields: [runId], references: [id], onDelete: Cascade)
  pickupTask PickupTask @relation(fields: [pickupTaskId], references: [id])

  @@unique([runId, sequenceNumber])
  @@index([pickupTaskId])
  @@map("route_run_stops")
}

// ───────────── Reports ─────────────

model Report {
  id               String       @id @default(uuid()) @db.Uuid
  reference        String       @unique @default(dbgenerated("('R-' || lpad(nextval('report_ref_seq')::text, 6, '0'))")) @db.VarChar(20)
  organizationId   String       @map("organization_id") @db.Uuid
  serviceAreaId    String       @map("service_area_id") @db.Uuid
  locationId       String?      @map("location_id") @db.Uuid
  reporterId       String       @map("reporter_id") @db.Uuid
  issueCode        IssueCode    @map("issue_code")
  description      String       @db.VarChar(2000)
  relatedTaskId    String?      @map("related_task_id") @db.Uuid
  assignedTeamId   String?      @map("assigned_team_id") @db.Uuid
  status           ReportStatus @default(OPEN)
  priority         Priority     @default(NORMAL)
  resolvedAt       DateTime?    @map("resolved_at") @db.Timestamptz(6)
  resolutionCode   String?      @map("resolution_code") @db.VarChar(50)
  publicResolution String?      @map("public_resolution") @db.VarChar(1000)
  version          Int          @default(1)
  createdAt        DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt        DateTime     @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization   Organization        @relation(fields: [organizationId], references: [id])
  serviceArea    ServiceArea         @relation(fields: [serviceAreaId], references: [id])
  location       CollectionLocation? @relation(fields: [locationId], references: [id])
  reporter       User                @relation("ReportReporter", fields: [reporterId], references: [id])
  relatedTask    PickupTask?         @relation(fields: [relatedTaskId], references: [id])
  assignedTeam   Team?               @relation(fields: [assignedTeamId], references: [id])
  events         ReportEvent[]
  attachments    Attachment[]
  linksAsPrimary ReportLink[]        @relation("LinkPrimary")
  linksAsRelated ReportLink[]        @relation("LinkRelated")

  @@index([organizationId, serviceAreaId, status, createdAt])
  @@index([reporterId, createdAt])
  @@index([assignedTeamId, status])
  @@map("reports")
}

model ReportEvent {
  id             String          @id @default(uuid()) @db.Uuid
  reportId       String          @map("report_id") @db.Uuid
  actorId        String          @map("actor_id") @db.Uuid
  eventType      ReportEventType @map("event_type")
  previousStatus ReportStatus?   @map("previous_status")
  nextStatus     ReportStatus?   @map("next_status")
  publicMessage  String?         @map("public_message") @db.VarChar(1000)
  internalNote   String?         @map("internal_note") @db.VarChar(2000)
  createdAt      DateTime        @default(now()) @map("created_at") @db.Timestamptz(6)

  report Report @relation(fields: [reportId], references: [id])
  actor  User   @relation(fields: [actorId], references: [id])

  @@index([reportId, createdAt])
  @@map("report_events")
}

model ReportLink {
  primaryReportId String   @map("primary_report_id") @db.Uuid
  relatedReportId String   @map("related_report_id") @db.Uuid
  relationType    LinkType @map("relation_type")
  createdAt       DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  primary Report @relation("LinkPrimary", fields: [primaryReportId], references: [id])
  related Report @relation("LinkRelated", fields: [relatedReportId], references: [id])

  @@id([primaryReportId, relatedReportId])
  @@map("report_links")
}

model Attachment {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @map("organization_id") @db.Uuid
  reportId       String?    @map("report_id") @db.Uuid
  pickupEventId  String?    @map("pickup_event_id") @db.Uuid
  storageKey     String     @unique @map("storage_key") @db.VarChar(255)
  originalName   String     @map("original_name") @db.VarChar(255)
  mimeType       String     @map("mime_type") @db.VarChar(100)
  sizeBytes      Int        @map("size_bytes")
  checksumSha256 String?    @map("checksum_sha256") @db.Char(64)
  scanStatus     ScanStatus @default(PENDING) @map("scan_status")
  createdById    String     @map("created_by_id") @db.Uuid
  createdAt      DateTime   @default(now()) @map("created_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])
  report       Report?      @relation(fields: [reportId], references: [id])
  pickupEvent  PickupEvent? @relation(fields: [pickupEventId], references: [id])
  createdBy    User         @relation(fields: [createdById], references: [id])

  @@index([reportId])
  @@index([pickupEventId])
  @@map("attachments")
}

// ───────────── Notifications, audit, infrastructure ─────────────

model NotificationPreference {
  userId    String              @map("user_id") @db.Uuid
  channel   NotificationChannel
  eventType String              @map("event_type") @db.VarChar(50)
  enabled   Boolean             @default(true)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, channel, eventType])
  @@map("notification_preferences")
}

model NotificationOutbox {
  id            String              @id @default(uuid()) @db.Uuid
  eventType     String              @map("event_type") @db.VarChar(50)
  recipientId   String              @map("recipient_id") @db.Uuid
  channel       NotificationChannel
  templateCode  String              @map("template_code") @db.VarChar(50)
  payload       Json
  deliveryKey   String              @unique @map("delivery_key") @db.VarChar(200)
  state         OutboxState         @default(PENDING)
  attempts      Int                 @default(0)
  nextAttemptAt DateTime            @default(now()) @map("next_attempt_at") @db.Timestamptz(6)
  lockedUntil   DateTime?           @map("locked_until") @db.Timestamptz(6)
  lastError     String?             @map("last_error") @db.VarChar(1000)
  sentAt        DateTime?           @map("sent_at") @db.Timestamptz(6)
  createdAt     DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)

  recipient User @relation(fields: [recipientId], references: [id])

  @@index([state, nextAttemptAt])
  @@map("notification_outbox")
}

model AuditEvent {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  actorId        String?  @map("actor_id") @db.Uuid
  action         String   @db.VarChar(80)
  entityType     String   @map("entity_type") @db.VarChar(40)
  entityId       String?  @map("entity_id") @db.Uuid
  changeSummary  Json?    @map("change_summary")
  requestId      String?  @map("request_id") @db.VarChar(64)
  ipAddress      String?  @map("ip_address") @db.VarChar(45)
  occurredAt     DateTime @default(now()) @map("occurred_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])
  actor        User?        @relation(fields: [actorId], references: [id])

  @@index([entityType, entityId, occurredAt])
  @@index([organizationId, occurredAt])
  @@map("audit_events")
}

model IdempotencyRecord {
  id             String   @id @default(uuid()) @db.Uuid
  actorId        String   @map("actor_id") @db.Uuid
  scope          String   @db.VarChar(80)
  key            String   @db.VarChar(100)
  requestHash    String   @map("request_hash") @db.Char(64)
  responseStatus Int      @map("response_status")
  responseBody   Json     @map("response_body")
  expiresAt      DateTime @map("expires_at") @db.Timestamptz(6)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  @@unique([actorId, scope, key])
  @@index([expiresAt])
  @@map("idempotency_records")
}

model ExportJob {
  id            String      @id @default(uuid()) @db.Uuid
  requestedById String      @map("requested_by_id") @db.Uuid
  exportType    String      @map("export_type") @db.VarChar(40)
  filters       Json
  state         ExportState @default(QUEUED)
  storageKey    String?     @map("storage_key") @db.VarChar(255)
  rowCount      Int?        @map("row_count")
  expiresAt     DateTime?   @map("expires_at") @db.Timestamptz(6)
  createdAt     DateTime    @default(now()) @map("created_at") @db.Timestamptz(6)
  finishedAt    DateTime?   @map("finished_at") @db.Timestamptz(6)

  requestedBy User @relation(fields: [requestedById], references: [id])

  @@map("export_jobs")
}
```

---

## 10. Extra SQL constraints (custom migration)

Prisma cannot express sequences used in defaults, CHECK constraints, partial unique indexes or exclusion constraints. Add them by hand:

1. Create the first migration **without applying it**: `npx prisma migrate dev --create-only --name init`.
2. Open `prisma/migrations/<timestamp>_init/migration.sql` and paste **Part A at the very top** (the tables' defaults need the sequences to exist first).
3. Paste **Part B at the end** of the same file.
4. Apply it: `npx prisma migrate dev`.

```sql
-- ── Part A: put at the TOP of the init migration ──
CREATE SEQUENCE IF NOT EXISTS report_ref_seq      START 1001;
CREATE SEQUENCE IF NOT EXISTS pickup_task_ref_seq START 1;
CREATE SEQUENCE IF NOT EXISTS route_run_ref_seq   START 1;
CREATE EXTENSION IF NOT EXISTS btree_gist;
```

```sql
-- ── Part B: put at the END of the init migration ──

-- Role scope must match its target
ALTER TABLE role_assignments ADD CONSTRAINT role_assignments_scope_chk
  CHECK ((scope_kind = 'SERVICE_AREA') = (service_area_id IS NOT NULL));

-- Coordinates in range
ALTER TABLE collection_locations ADD CONSTRAINT collection_locations_coords_chk
  CHECK ((latitude  IS NULL OR latitude  BETWEEN -90  AND 90)
     AND (longitude IS NULL OR longitude BETWEEN -180 AND 180));

-- Calendar SHIFT needs a target date
ALTER TABLE service_calendar_exceptions ADD CONSTRAINT calendar_shift_chk
  CHECK ((rule = 'SHIFT') = (shift_to_date IS NOT NULL));

-- Unavailability belongs to exactly one resource
ALTER TABLE resource_unavailability ADD CONSTRAINT unavailability_one_resource_chk
  CHECK (num_nonnulls(team_id, vehicle_id) = 1 AND ends_at > starts_at);

-- Valid windows
ALTER TABLE schedule_plans ADD CONSTRAINT schedule_plans_window_chk CHECK (window_end > window_start);
ALTER TABLE pickup_tasks   ADD CONSTRAINT pickup_tasks_window_chk   CHECK (planned_window_end > planned_window_start);
ALTER TABLE route_runs     ADD CONSTRAINT route_runs_window_chk     CHECK (ends_at > starts_at);

-- Completed tasks must say when and by whom
ALTER TABLE pickup_tasks ADD CONSTRAINT pickup_tasks_completed_chk
  CHECK (status <> 'COMPLETED' OR (completed_at IS NOT NULL AND completed_by_id IS NOT NULL));

-- Resolved reports must carry resolution details
ALTER TABLE reports ADD CONSTRAINT reports_resolved_chk
  CHECK (status <> 'RESOLVED' OR (resolved_at IS NOT NULL AND resolution_code IS NOT NULL));

-- No self links
ALTER TABLE report_links ADD CONSTRAINT report_links_not_self_chk
  CHECK (primary_report_id <> related_report_id);

-- Attachment has exactly one owner, max 5 MB
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_chk
  CHECK (num_nonnulls(report_id, pickup_event_id) = 1);
ALTER TABLE attachments ADD CONSTRAINT attachments_size_chk
  CHECK (size_bytes > 0 AND size_bytes <= 5242880);

-- A task can be on only one active stop at a time
CREATE UNIQUE INDEX route_run_stops_one_active_per_task
  ON route_run_stops (pickup_task_id) WHERE active;

-- A vehicle / team cannot run two overlapping published or active runs
ALTER TABLE route_runs ADD CONSTRAINT route_runs_vehicle_no_overlap
  EXCLUDE USING gist (vehicle_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (vehicle_id IS NOT NULL AND status IN ('PUBLISHED', 'ACTIVE'));
ALTER TABLE route_runs ADD CONSTRAINT route_runs_team_no_overlap
  EXCLUDE USING gist (team_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (team_id IS NOT NULL AND status IN ('PUBLISHED', 'ACTIVE'));
```

**Append-only history (production hardening).** Run the API with a restricted database role so history cannot be edited:

```sql
CREATE ROLE smartwaste_app LOGIN PASSWORD 'change-me';
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO smartwaste_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO smartwaste_app;
REVOKE UPDATE, DELETE ON audit_events, report_events, pickup_events FROM smartwaste_app;
```

---

## 11. Core code skeleton

These snippets fix the patterns every module follows. They are starting points, not finished code.

### 11.1 `src/lib/prisma.ts`

```ts
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();
```

### 11.2 `src/lib/errors.ts` — error contract from `sysem-design.md` §12.5

```ts
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = req.id as string | undefined;
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, requestId, details: err.details } });
  }
  if (err instanceof ZodError) {
    return res.status(422).json({
      error: { code: 'VALIDATION_FAILED', message: 'Some fields are invalid.', requestId,
        details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) },
    });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return res.status(409).json({ error: { code: 'DUPLICATE', message: 'A record with these values already exists.', requestId } });
  }
  req.log?.error({ err }, 'unhandled error');
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong.', requestId } });
};
```

### 11.3 `src/types/express.d.ts`

```ts
import type { RoleCode } from '@prisma/client';

export interface AuthContext {
  userId: string;
  organizationId: string;
  sessionId: string;
  assignments: { role: RoleCode; serviceAreaId: string | null }[]; // null = organization-wide
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
```

### 11.4 `src/middleware/requireAuth.ts`

```ts
import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';

export const SESSION_COOKIE = 'sw_session';

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token: string | undefined = req.cookies?.[SESSION_COOKIE];
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: { user: { include: { roleAssignments: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'ACTIVE') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
  }

  req.auth = {
    userId: session.userId,
    organizationId: session.user.organizationId,
    sessionId: session.id,
    assignments: session.user.roleAssignments
      .filter((a) => a.effectiveFrom <= now && (!a.effectiveUntil || a.effectiveUntil > now))
      .map((a) => ({ role: a.role, serviceAreaId: a.scopeKind === 'ORGANIZATION' ? null : a.serviceAreaId })),
  };
  next();
};
```

### 11.5 `src/lib/authz.ts` — role and area scope checks

```ts
import type { RoleCode } from '@prisma/client';
import type { AuthContext } from '../types/express.js';

/** True if the user holds one of `roles` for `serviceAreaId` (or organization-wide). */
export function hasRole(auth: AuthContext, roles: RoleCode[], serviceAreaId?: string): boolean {
  return auth.assignments.some(
    (a) => roles.includes(a.role) && (a.serviceAreaId === null || a.serviceAreaId === serviceAreaId),
  );
}

/** Area filter for list queries: 'ALL' or the list of permitted area ids. */
export function areaScope(auth: AuthContext, roles: RoleCode[]): 'ALL' | string[] {
  const matching = auth.assignments.filter((a) => roles.includes(a.role));
  if (matching.some((a) => a.serviceAreaId === null)) return 'ALL';
  return matching.map((a) => a.serviceAreaId!);
}
```

### 11.6 `src/modules/reports/reports.schema.ts`

```ts
import { z } from 'zod';

export const resolveReportSchema = z.object({
  expectedVersion: z.number().int().positive(),
  resolutionCode: z.string().min(2).max(50),
  publicMessage: z.string().trim().min(1).max(1000),
  relatedTaskId: z.string().uuid().optional(),
});
export type ResolveReportInput = z.infer<typeof resolveReportSchema>;
```

### 11.7 `src/modules/reports/reports.service.ts` — transaction + version check + history + outbox + audit

```ts
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { hasRole } from '../../lib/authz.js';
import type { AuthContext } from '../../types/express.js';
import type { ResolveReportInput } from './reports.schema.js';

export async function resolveReport(auth: AuthContext, reportId: string, input: ResolveReportInput) {
  return prisma.$transaction(async (tx) => {
    const report = await tx.report.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    // 404, not 403, so out-of-scope users cannot learn the report exists
    if (!report || !hasRole(auth, ['ADMIN', 'SUPERVISOR'], report.serviceAreaId)) {
      throw new AppError(404, 'NOT_FOUND', 'Report not found.');
    }
    if (report.status !== 'IN_PROGRESS' && report.status !== 'OPEN') {
      throw new AppError(409, 'INVALID_TRANSITION', `A ${report.status} report cannot be resolved.`);
    }

    const updated = await tx.report.updateMany({
      where: { id: reportId, version: input.expectedVersion },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolutionCode: input.resolutionCode,
        publicResolution: input.publicMessage,
        relatedTaskId: input.relatedTaskId ?? report.relatedTaskId,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new AppError(409, 'VERSION_CONFLICT',
        'This report changed after you opened it. Refresh and review the latest version.',
        { currentVersion: report.version });
    }

    await tx.reportEvent.create({
      data: {
        reportId, actorId: auth.userId, eventType: 'RESOLVED',
        previousStatus: report.status, nextStatus: 'RESOLVED', publicMessage: input.publicMessage,
      },
    });
    await tx.notificationOutbox.create({
      data: {
        eventType: 'report.resolved', recipientId: report.reporterId, channel: 'EMAIL',
        templateCode: 'report_resolved', payload: { reportId, reference: report.reference },
        deliveryKey: `report.resolved:${reportId}:v${report.version + 1}`,
      },
    });
    await tx.auditEvent.create({
      data: {
        organizationId: auth.organizationId, actorId: auth.userId, action: 'report.resolve',
        entityType: 'report', entityId: reportId, changeSummary: { from: report.status, to: 'RESOLVED' },
      },
    });

    return tx.report.findUniqueOrThrow({ where: { id: reportId }, include: { assignedTeam: true, serviceArea: true } });
  });
}
```

### 11.8 `src/modules/reports/reports.router.ts`

```ts
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { resolveReportSchema } from './reports.schema.js';
import { resolveReport } from './reports.service.js';

export const reportsRouter = Router();

reportsRouter.post('/:id/resolve', requireAuth, async (req, res) => {
  const input = resolveReportSchema.parse(req.body);
  const report = await resolveReport(req.auth!, req.params.id, input);
  res.json({ data: report }); // map to a DTO in reports.dto.ts — never return internal notes
});
```

### 11.9 `src/app.ts`

```ts
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { errorHandler } from './lib/errors.js';
import { reportsRouter } from './modules/reports/reports.router.js';

export function buildApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(pinoHttp({ genReqId: () => randomUUID(), redact: ['req.headers.cookie'] }));
  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/v1/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 10 }));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/v1/reports', reportsRouter);
  // app.use('/api/v1/auth', authRouter); ...other modules

  app.use(errorHandler);
  return app;
}
```

### 11.10 Schedule generation (`src/modules/scheduling/generate.ts`)

```ts
import rrulePkg from 'rrule';
import { DateTime } from 'luxon';
import { prisma } from '../../lib/prisma.js';

const { RRule } = rrulePkg;

/** Idempotent: running twice creates each occurrence once (unique occurrence_key). */
export async function generateTasksForPlan(planId: string, horizonDays = 14) {
  const plan = await prisma.schedulePlan.findUniqueOrThrow({
    where: { id: planId },
    include: { locations: true, serviceArea: true },
  });
  const zone = plan.serviceArea.timeZone;
  const today = DateTime.now().setZone(zone).startOf('day');

  // RRULE dates are treated as "floating" calendar dates at UTC midnight
  const rule = new RRule({
    ...RRule.parseString(plan.recurrenceRule),
    dtstart: plan.effectiveFrom,
    until: plan.effectiveUntil ?? undefined,
  });
  const from = new Date(Date.UTC(today.year, today.month - 1, today.day));
  const to = new Date(from.getTime() + horizonDays * 86_400_000);

  const exceptions = await prisma.serviceCalendarException.findMany({
    where: { serviceAreaId: plan.serviceAreaId, serviceDate: { gte: from, lte: to },
      OR: [{ categoryId: null }, { categoryId: plan.categoryId }] },
  });
  const exceptionByDate = new Map(exceptions.map((e) => [e.serviceDate.toISOString().slice(0, 10), e]));

  const hhmm = (d: Date) => d.toISOString().slice(11, 16); // @db.Time comes back as 1970-01-01THH:MM
  const rows = [];
  for (const occurrence of rule.between(from, to, true)) {
    let isoDate = occurrence.toISOString().slice(0, 10);
    const ex = exceptionByDate.get(isoDate);
    if (ex?.rule === 'NO_SERVICE') continue;
    if (ex?.rule === 'SHIFT' && ex.shiftToDate) isoDate = ex.shiftToDate.toISOString().slice(0, 10);

    const start = DateTime.fromISO(`${isoDate}T${hhmm(plan.windowStart)}`, { zone }).toUTC().toJSDate();
    const end = DateTime.fromISO(`${isoDate}T${hhmm(plan.windowEnd)}`, { zone }).toUTC().toJSDate();
    for (const { locationId } of plan.locations) {
      rows.push({
        planId: plan.id, locationId, categoryId: plan.categoryId,
        serviceDate: new Date(`${isoDate}T00:00:00Z`),
        occurrenceKey: `${plan.id}:${locationId}:${isoDate}:${hhmm(plan.windowStart)}`,
        plannedWindowStart: start, plannedWindowEnd: end,
      });
    }
  }
  const result = await prisma.pickupTask.createMany({ data: rows, skipDuplicates: true });
  return { candidates: rows.length, created: result.count };
}
```

### 11.11 Outbox relay (`src/worker.ts` excerpt)

```ts
import { prisma } from './lib/prisma.js';

async function claimBatch() {
  // SKIP LOCKED lets several workers run safely; locked_until recovers crashed workers
  return prisma.$queryRaw<{ id: string }[]>`
    UPDATE notification_outbox
       SET state = 'PROCESSING', attempts = attempts + 1, locked_until = now() + interval '2 minutes'
     WHERE id IN (
       SELECT id FROM notification_outbox
        WHERE (state IN ('PENDING', 'FAILED') AND next_attempt_at <= now())
           OR (state = 'PROCESSING' AND locked_until < now())
        ORDER BY next_attempt_at
        LIMIT 20
        FOR UPDATE SKIP LOCKED)
    RETURNING id`;
}
// For each id: load row, render template, send with nodemailer,
// then set SENT / FAILED (next_attempt_at = now() + backoff) / DEAD after 5 attempts.
```

### 11.12 Safe CSV cell (`src/lib/csv.ts`)

```ts
/** Prevent spreadsheet formula injection (same rule as admin-portal/src/data.ts). */
export const safeCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};
```

---

## 12. Environment, Docker and setup

### 12.1 `docker-compose.yml`

Port **5433** is used on the host because a locally installed PostgreSQL usually already occupies 5432.

```yaml
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: smartwaste
      POSTGRES_PASSWORD: smartwaste_dev
      POSTGRES_DB: smartwaste
    ports:
      - "5433:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U smartwaste"]
      interval: 5s
      retries: 10

  mailpit:
    image: axllent/mailpit
    ports:
      - "1025:1025"   # SMTP
      - "8025:8025"   # web inbox http://localhost:8025

volumes:
  pgdata:
```

### 12.2 `.env.example`

```dotenv
NODE_ENV=development
PORT=4000
DATABASE_URL=postgresql://smartwaste:smartwaste_dev@localhost:5433/smartwaste?schema=public
TEST_DATABASE_URL=postgresql://smartwaste:smartwaste_dev@localhost:5433/smartwaste_test?schema=public
CORS_ORIGIN=http://127.0.0.1:5173
SESSION_TTL_HOURS=12
UPLOAD_DIR=./storage/uploads
MAX_UPLOAD_MB=5
SMTP_HOST=localhost
SMTP_PORT=1025
MAIL_FROM="SmartWaste <no-reply@smartwaste.local>"
SCHEDULE_HORIZON_DAYS=14
```

Copy to `.env` (never commit `.env`). The values above are local development placeholders only.

### 12.3 `package.json` scripts

```json
{
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file=.env src/server.ts",
    "worker": "tsx watch --env-file=.env src/worker.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node --env-file=.env dist/server.js",
    "db:up": "docker compose up -d",
    "db:migrate": "prisma migrate dev",
    "db:deploy": "prisma migrate deploy",
    "db:seed": "tsx --env-file=.env prisma/seed.ts",
    "db:studio": "prisma studio",
    "test": "vitest run",
    "lint": "eslint ."
  },
  "prisma": {
    "seed": "tsx --env-file=.env prisma/seed.ts"
  }
}
```

### 12.4 `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

### 12.5 First-time setup (PowerShell, inside `backend/`)

```powershell
Copy-Item .env.example .env
```

```powershell
docker compose up -d
```

```powershell
npx prisma migrate dev --create-only --name init
```

Now edit the generated `migration.sql` as described in §10, then:

```powershell
npx prisma migrate dev
```

```powershell
npm run db:seed
```

```powershell
npm run dev
```

API: `http://127.0.0.1:4000/health`. Database browser: `npx prisma studio`. Test inbox: `http://localhost:8025`.

### 12.6 Seed data

`prisma/seed.ts` should recreate the admin-portal demo so the UI looks the same after switching to the API: one organization (time zone `Asia/Kathmandu`), service areas Ward A / B / C, categories (General, Recyclable, Organic), teams Team 01–03, vehicles V-02 and V-03, route templates A-01 and B-01, reports R-1042 / R-1041 / R-1031, three users (one ADMIN, one COLLECTOR in Team 02, one RESIDENT) with argon2-hashed development passwords, and one weekly schedule plan per ward. Use `upsert` so the seed can run repeatedly.

---

## 13. Connecting the admin portal

1. Add a Vite dev proxy in `admin-portal/vite.config.ts` so the browser sees one origin and the session cookie works:

   ```ts
   server: { proxy: { '/api': 'http://127.0.0.1:4000' } }
   ```

2. Replace `LocalStorageRepository` in `admin-portal/src/api.ts` with per-resource functions (`listReports`, `assignReport`, `resolveReport`, …) that call `fetch('/api/v1/...', { credentials: 'include' })`.
3. Add `@tanstack/react-query` for loading, error, retry and cache invalidation after mutations.
4. Send `expectedVersion` on every edit; show the 409 message with a "Reload" button.
5. Add a login page and redirect to it on any 401.
6. Remove the fixed Figma totals from Overview/Analytics and read `GET /dashboard` and `GET /analytics/collections`.
7. Remove the "Reset demo data" and "Role-based access" controls in the API-connected build.

---

## 14. Testing plan

| Layer | Tool | Must cover |
| --- | --- | --- |
| Unit | Vitest | Status transition rules, `hasRole`/`areaScope`, RRULE expansion, time-zone window conversion, CSV safety |
| Integration (DB) | Vitest + real PostgreSQL (`smartwaste_test`) | Unique occurrence key, exclusion constraints, transaction rollback, outbox written with state change |
| API | Supertest against `buildApp()` | 401 without cookie, 404 for out-of-scope report, 409 on stale `expectedVersion`, 422 error shape, idempotent retry |
| Authorization matrix | Supertest | Resident A cannot read resident B's report; Ward A supervisor cannot assign/export Ward B; suspended user rejected |
| Worker | Vitest | Outbox retry/backoff, DEAD after max attempts, generation job run twice = same task count |

Reset the test database before each run with `npx prisma migrate reset --force` against `TEST_DATABASE_URL`.

---

## 15. Phase 1 checklist and exit criteria

| # | Task | Done when |
| --- | --- | --- |
| 1 | Create `backend/`, install packages, Docker Compose up | `GET /health` returns `{ ok: true }` |
| 2 | Prisma schema + custom migration (§9, §10) | `prisma migrate dev` succeeds; constraints visible in Prisma Studio / psql |
| 3 | Seed script | Seed runs twice without errors or duplicates |
| 4 | Auth module: login, logout, `/me`, invitations | Login sets HttpOnly cookie; logout revokes; suspended user gets 401 |
| 5 | Authorization helpers + middleware | Authorization matrix tests pass |
| 6 | Config + fleet modules | CRUD with validation, deactivation instead of delete |
| 7 | Scheduling + generation job | Running generation twice yields identical task count |
| 8 | Collections + routes modules | Overlapping vehicle run rejected with 409; collector can complete only assigned tasks |
| 9 | Reports module | Full lifecycle with events; stale edit returns 409 |
| 10 | Outbox worker + Mailpit | Resolution email visible in Mailpit; failed send retried |
| 11 | Analytics `/dashboard` | Totals match direct SQL counts for the same filters |
| 12 | OpenAPI docs at `/api/docs` | Every route documented from Zod schemas |

**Phase 1 exit:** acceptance scenarios 1–8 from `sysem-design.md` §22.3 pass as automated tests against the seeded database.

# Diagram strategy for the final report (Structured approach)

**Project:** SafaiRoute, a citizen-centric smart waste collection and dynamic route management system (CAPJ356 Project II).
**Approach:** Structured (traditional). This was decided on 2026-12-20.
**Tool:** draw.io, the CASE tool named in report §4.1.1. Every diagram's `.drawio` source is kept in this folder.

This plan lists every figure the TU syllabus requires for a structured-approach report. It fixes the notation for each one so all figures look like they came from one textbook. It also gives the order in which to draw them and the checks each figure must pass before it goes into the report.

---

## 1. Figures the report needs

The section numbers follow the syllabus ("Prescribed chapters in the main report"). Figures are numbered by chapter, for example *Figure 3.4*.

| # | Report section | Figure | Notation | Source of truth |
|---|---|---|---|---|
| F1 | 1.5 Development Methodology | Development model (Incremental model) | Classic block/stage diagram | `PROGRESS.md` phases |
| F2 | 3.1.1 Functional requirements | Use case diagram, with use case descriptions as tables | UML use case | Proposal §4 (requirements, actors) |
| F3 | 3.1.3 Data modelling | ER diagram | **Chen notation** | `backend/app/models.py` |
| F4 | 3.1.4 Process modelling | DFD Level 0 (context diagram) | **Gane & Sarson** | Proposal §5.3.1 + modules |
| F5 | 3.1.4 | DFD Level 1 | Gane & Sarson | as above |
| F6–F9 | 3.1.4 | DFD Level 2 for processes 3.0, 5.0, 6.0 and 7.0 | Gane & Sarson | module `service.py` files |
| F10 | 3.2.1 Architectural design | Three-tier client–server architecture | Layered block diagram | `CLAUDE.md`, `docker-compose.yml` |
| F11 | 3.2.2 Database schema design | Relational schema (tables, PK and FK) | Table boxes with FK→PK arrows | Alembic migrations + `models.py` |
| F12 | 3.2.3 Interface design | Wireframes of the key screens (mobile and portal) | Low-fidelity wireframes | Figma file, live pages |
| F13 | 3.2.4 Physical DFD | Physical DFD (Level 1) | Gane & Sarson with location strip | Implemented modules and tables |
| F14 | 3.3 Algorithm details | Main algorithm flowchart (5 stages) | **ANSI/ISO 5807 flowchart** | Proposal §5.3.3 |
| F15–F18 | 3.3 | Sub-flowcharts: priority scoring, demand clustering, route optimisation, dynamic re-optimisation | ANSI flowchart | `reports/priority.py`, `routing/` |

The Gantt chart (proposal Fig. 4) is reused and updated with the actual dates; it goes in the report's Chapter 1 or in an appendix.

**Not drawn**, because they belong to the object-oriented approach: class, object, sequence, state, activity, component and deployment diagrams. Keeping them out keeps the report purely structured. Add one only if the supervisor asks for it.

---

## 2. Notation rules (one standard per diagram type)

### 2.1 Use case diagram (UML)
- Stick-figure **actors** outside a rectangular **system boundary** titled "SafaiRoute System".
- **Primary actors** go on the left and **secondary systems** on the right: *Road Routing Service (OSRM)* and *GPS*.
- Use cases are **ovals** named verb + noun ("Submit Waste Report").
- Use plain association lines only, with `<<include>>` and `<<extend>>` as dashed arrows. Keep relationships on one level, at most two per use case.
- Actors follow the proposal: **Citizen**, **Municipal Administrator**, **Driver/Collector**. The code also has a *Supervisor* role, which is drawn as a specialisation of Municipal Administrator using a generalisation arrow with a hollow triangle. (The proposal uses "Citizen" while the code uses "Resident". The report uses the proposal's word.)
- If it gets crowded, split it into **two diagrams**: (a) Citizen and Driver, (b) Municipal Administrator. Each use case gets a description table: ID, name, actor, precondition, main flow, alternate flow, postcondition.

### 2.2 ER diagram (Chen notation)
- **Entity**: rectangle. **Weak entity**: double rectangle.
- **Relationship**: diamond. **Identifying relationship**: double diamond.
- **Attribute**: oval. **Primary key**: underlined name. **Partial key**: dashed underline. **Multivalued**: double oval. **Derived**: dashed oval. **Composite**: oval with child ovals.
- Cardinality is written on each line as `1`, `N` or `M`. **Total participation** is a double line.
- Show **conceptual entities only**: no surrogate FKs as attributes, and no technical tables (sessions, audit events, invitations, route revisions).
- Planned entities and relationships (the final list is checked against `models.py` when drawing):

  | Entity | Type | Key attributes shown |
  |---|---|---|
  | Ward (service area) | strong | <u>ward_id</u>, name, code |
  | Zone | strong | <u>zone_id</u>, name, boundary |
  | User | strong | <u>user_id</u>, name, email, phone, status, {role} (multivalued) |
  | Collection Location | strong | <u>location_id</u>, address, point |
  | Report | strong | <u>report_id</u>, type, status, point, accuracy, captured_at, waste_amount, priority_score (derived) |
  | Report Photo | weak (of Report) | <u>photo_no</u>, file, size |
  | Vehicle | strong | <u>vehicle_id</u>, plate_no, capacity_kg, depot |
  | Vehicle Position | weak (of User/collector) | <u>recorded_at</u>, point, accuracy, accepted |
  | Route | strong | <u>route_id</u>, date, status, distance, duration |
  | Route Stop | weak (of Route) | <u>sequence_no</u>, status, arrived_at, completed_at |
  | Route Incident | strong | <u>incident_id</u>, kind, note, reported_at |
  | Notification | strong | <u>notification_id</u>, kind, title, read_at |
  | Pickup Schedule | strong | <u>schedule_id</u>, weekday, time window (only if scheduling is built before the report) |

  Relationships: Ward *contains* Zone (1:N); Zone *covers* Collection Location (1:N); Citizen *owns* Collection Location (1:N); User *submits* Report (1:N); Staff *verifies* / *is assigned* Report (1:N); Report *has* Report Photo (1:N, identifying); Ward *operates* Vehicle (1:N); Driver *drives* Vehicle (1:1); Route *uses* Vehicle (N:1); Route *consists of* Route Stop (1:N, identifying); Route Stop *serves* Report / Location (M:N, which becomes `route_stop_items` in the schema); Route *has* Route Incident (1:N); User *receives* Notification (1:N); Zone *follows* Pickup Schedule (1:N).
- Layout: put Report and Route at the centre, Ward/Zone at the top, and User on the left. Keep it to one A4 landscape page. If attributes make it unreadable, draw entities and relationships with **key attributes only** on the main figure, and list the full attributes in the schema (F11).

### 2.3 Data flow diagrams (Gane & Sarson)
- **External entity**: square/rectangle (shaded edge). **Process**: rounded rectangle with an **ID strip** at the top (`1.0`) and a verb-phrase name. **Data store**: open-ended rectangle with an ID box (`D1`). **Data flow**: labelled arrow, named with a noun.
- Rules every DFD must pass:
  1. Every process has at least one input and one output (no black holes or miracles).
  2. No flow between two entities, two stores, or an entity and a store: data always passes through a process.
  3. **Balancing**: the inputs and outputs of a parent process equal the net inputs and outputs of its child diagram.
  4. Numbering: level 1 is `1.0…8.0`, and level 2 under process 5.0 is `5.1, 5.2…`.
  5. A repeated entity or store gets a **diagonal stroke** (entity) or a **double vertical line** (store) instead of crossing lines.
  6. Flow labels are specific ("verified report", not "data"). A process that reads and writes the same store uses one double-headed arrow with a label for each direction ("report / updated status"); two different data flows between other symbols are drawn as two arrows.
- **Level 0 (context):** one process, *0 SafaiRoute System*. Entities: Citizen, Municipal Administrator, Driver/Collector, Road Routing Service (OSRM).
- **Level 1 (draft; finalised while drawing):**

  | Process | Data stores used |
  |---|---|
  | 1.0 Manage Accounts and Access | D1 Users |
  | 2.0 Manage Wards, Zones and Locations | D2 Wards and Zones, D3 Collection Locations |
  | 3.0 Handle Requests and Reports | D4 Reports, D2, D1 |
  | 4.0 Manage Vehicles | D5 Vehicles |
  | 5.0 Plan and Optimise Routes | D4, D5, D7 Routes, D6 Vehicle Positions |
  | 6.0 Track Vehicles | D6 Vehicle Positions, D3 |
  | 7.0 Execute Collection | D7 Routes, D8 Route Incidents, D4 |
  | 8.0 Send Notifications | D9 Notifications, D1 |
  | (9.0 Manage Collection Schedules) | (D10 Pickup Schedules), drawn only if built |

  The audit log is a technical store. It is left out of the logical DFDs and shown only in the physical DFD.
- **Level 2** for the four processes that carry the project's logic:
  - **3.0** → 3.1 Submit Report, 3.2 Locate Zone, 3.3 Verify Report, 3.4 Calculate Priority, 3.5 Assign / Close Report
  - **5.0** → 5.1 Collect Waiting Demand, 5.2 Cluster Demand, 5.3 Get Road Distances, 5.4 Optimise Route, 5.5 Publish Route, 5.6 Re-optimise on Event
  - **6.0** → 6.1 Receive GPS Readings, 6.2 Filter Readings, 6.3 Update Live Position, 6.4 Alert Nearby Citizens
  - **7.0** → 7.1 Load Assigned Route, 7.2 Start Route, 7.3 Record Stop Outcome, 7.4 Report Incident, 7.5 Finish Route
- The old Mermaid DFDs in `backend-foundation.md` §6 were written for the earlier Node design (schedule plans, pickup tasks, 11 stores). They are **not** copied. The new set follows the proposal and the modules actually built.

### 2.4 Physical DFD
- Uses the same Gane & Sarson shapes and the same numbering as the level 1 DFD, so the two can be compared side by side.
- Each process shows **how and where** it runs in the location strip at the bottom of the box, for example "FastAPI · `POST /reports`" or "Mobile app (Expo)".
- Stores carry **real table names** (`D4 reports, report_photos, report_events`).
- Flows carry the **medium**: "HTTPS JSON", "multipart photo upload", "GPS batch every 10 s", "OSRM HTTP table request".
- The audit log (`audit_events`) appears here.

### 2.5 Architecture diagram
- A three-tier client–server block diagram with three horizontal layers:
  - **Presentation:** Mobile app (Citizen, Driver), Admin portal (browser).
  - **Application:** FastAPI server, with one inner box per module (auth, users, zones, reports, tracking, fleet, routing, notifications) and the algorithm components (priority scoring, clustering, OR-Tools solver).
  - **Data:** PostgreSQL 16 + PostGIS, photo storage (`uploads/`).
- External services sit on the side: OSRM (Docker), Google Maps / OpenStreetMap tiles, the GPS on the driver's phone.
- Arrows are labelled with the protocol (HTTPS/REST JSON, cookie or Bearer session, SQL).

### 2.6 Database schema
- One box per table, named in `snake_case` exactly as in the database. Columns show their type. `PK` and `FK` are marked in a left column, and `UNIQUE` / `NOT NULL` are noted where they matter.
- FK lines run from the FK column to the referenced PK, with crow's-foot ends (draw.io "Entity Relation" library).
- All application tables are drawn, in two figures if needed: (a) accounts and areas: organizations, service_areas, users, role_assignments, sessions, invitations, audit_events, zones, collection_locations; (b) operations: reports, report_photos, report_events, vehicles, vehicle_positions, routes, route_revisions, route_stops, route_stop_items, route_incidents, notifications, pickup_schedules, pickup_cancellations.

### 2.7 Interface design (wireframes)
- Low-fidelity, greyscale wireframes in draw.io's *Mockups* library, showing the layout only. The mobile screens follow the Figma frames (`dM570xMu2qJyM4H5cAoNGx`).
- Screens: Citizen (Home, Submit Report, My Reports, Live Vehicle); Driver (Today, Route map, Stop details); Portal (Home dashboard, Reports, Plan a route).
- Real screenshots go in the **Appendix**, not here, as the syllabus puts screenshots in the appendices.

### 2.8 Algorithm flowcharts (ANSI/ISO 5807)
- **Terminator**: rounded oval (Start/End). **Input/Output**: parallelogram. **Process**: rectangle. **Decision**: diamond with Yes/No on its exits. **Predefined process**: rectangle with double side bars, used for each sub-algorithm. **Connector**: small circle (on-page) or pentagon (off-page). **Database read/write**: cylinder.
- Flow runs top to bottom, decisions branch to the right, and loops return on the left.
- The main flowchart F14 follows the proposal's five steps: Preprocess → Priority Calculation → Demand Aggregation → Route Optimisation → Dynamic Re-optimisation. Each step is a predefined-process box that is expanded in F15–F18.
- F15 uses the proposal's exact weights: `P = 0.30·U + 0.25·W + 0.20·A + 0.15·S + 0.10·M`.

---

## 3. Common look (all figures)

| Setting | Value |
|---|---|
| Page | A4: portrait, or landscape for the ER diagram, schema and level 1 DFD |
| Font | **Times New Roman**, 11 pt in shapes and 10 pt on flow labels (matches the report's font) |
| Colour | **Black on white only**: no fills except light grey (#F2F2F2) on external entities and ID strips; no shadows, gradients or rounded "app" styling. The bound copy is printed. |
| Lines | 1 pt black, **orthogonal** connectors, arrowheads only where flow has a direction, no crossings (use the duplicate-symbol rule instead) |
| Grid | 10 px grid with snap on, and shapes the same size per type |
| Caption | Not drawn inside the figure: Word adds "Figure 3.x: …" below it (bold, 12 pt, centred, per the syllabus) |
| Export | PNG at **300 DPI** with a transparent background off, plus the `.drawio` source. Insert at 100 % width of the text area. |
| Files | `diagrams/F05-dfd-level1.drawio` → `diagrams/png/F05-dfd-level1.png`. Saved uncompressed (File → Properties → Compressed off) so git diffs are readable. |

---

## 4. Order of work

Each diagram feeds the next one, so they are drawn in this order:

1. **F2 Use case**: fixes the actors and functions. Everything else must trace back to it.
2. **F4 Context DFD → F5 Level 1 → F6–F9 Level 2**: fixes the processes and data stores.
3. **F3 ER diagram**: the DFD data stores must map onto its entities.
4. **F11 Schema**: the ER diagram mapped to tables, checked against the migrations.
5. **F10 Architecture**, then **F13 Physical DFD**: the level 1 DFD mapped onto the real components.
6. **F14–F18 Flowcharts**: the algorithm (Chapter 3.3).
7. **F12 Wireframes** and **F1 Methodology**.

Status (2026-12-20): first drafts exist for every figure except F12 and F1.

| File | Figure |
| --- | --- |
| `F02a-use-case-citizen.drawio`, `F02b-use-case-driver.drawio`, `F02c-use-case-administrator.drawio` | F2, split by actor so each fits one page |
| `F03-er-diagram.drawio` | F3 |
| `F04-dfd-level0-context.drawio`, `F05-dfd-level1.drawio` | F4, F5 |
| `F06-dfd-level2-reports.drawio` … `F09-dfd-level2-collection.drawio` | F6–F9 (processes 3.0, 5.0, 6.0, 7.0) |
| `F10-architecture.drawio` | F10 |
| `F11a-database-schema-accounts.drawio`, `F11b-database-schema-operations.drawio` | F11 in two parts (F11b shows the account tables as stubs) |
| `F13-physical-dfd.drawio` | F13 |
| `F14-flowchart-algorithm.drawio` … `F18-flowchart-reoptimization.drawio` | F14–F18 |

How each diagram is made: Claude writes the `.drawio` XML directly from the code and the proposal, so names and layout are exact and can be redrawn. You open it in draw.io (desktop or app.diagrams.net) to review and adjust, then export the PNG.

---

## 5. Consistency checks before a figure goes into the report

- [ ] Every use case is served by at least one DFD process, and every DFD process traces back to a use case.
- [ ] Every DFD data store maps to one or more ER entities, and every ER entity maps to a table in the schema.
- [ ] Names match across all figures (Citizen, Municipal Administrator and Driver/Collector are used the same way everywhere).
- [ ] The level 2 DFDs balance with their level 1 parent.
- [ ] The physical DFD has the same process numbers as the level 1 DFD.
- [ ] The weights and steps in the flowchart match proposal §5.3.3 exactly.
- [ ] The figure is readable when printed on A4 at 100 % (smallest text ≥ 9 pt).
- [ ] The figure is listed in the report's *List of Figures*.

---

## 6. Points to confirm with the supervisor

1. **Scheduling module:** draw Pickup Schedule (ER) and process 9.0 (DFD) only if the module is built before the report is submitted.
2. **Actor names:** the report uses the proposal's names (Citizen, Municipal Administrator, Driver/Collector) and adds Supervisor as a specialisation.
3. **Front-end stack:** the proposal names Flutter, but the app is built with React Native (Expo). The architecture diagram shows what was built, and the report should state the change in §4.1.1.

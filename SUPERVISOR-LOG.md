# SafaiRoute: Supervisor Log Sheet

**Project:** SafaiRoute, Citizen-Centric Smart Waste Collection and Dynamic Route Management System (CAPJ356 Project II)
**Team:** Nabin Budha (6-2-456-46-2023), Sumit Duwal (6-2-456-62-2023)
**Supervisor:** _(name)_

Dates are in Bikram Sambat (BS), as recorded by the team. Add a row after every visit, and track each suggestion until it is done.

---

## 1. Meetings

| # | Date (BS) | Work shown | Supervisor's suggestions and feedback | Team's tasks after the meeting | Supervisor's signature |
| --- | --- | --- | --- | --- | --- |
| 1 | 2083-08-15 (Mangsir 15) | Figma designs; admin portal (frontend on demo data) | 1. Implement the notification system. 2. Make GPS tracking more accurate. | Build backend and authentication first; plan notifications (FCM) and GPS tracking | |
| 2 | 2083-08-21 (Mangsir 21) | Mobile app (resident and collector screens); admin portal with real login and authentication | _(none recorded)_ | Zones (PostGIS), requests and reports, admin verification, priority scoring, GPS with accuracy filtering, in-app notifications (plan for visit 3: `PROGRESS.md` §5.0) | |

## 2. Suggestions tracker

| ID | Date given (BS) | Suggestion | Proposal reference | Status | Done in / date | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| S-1 | 2083-08-15 (Mangsir 15) | Implement the notification system | §4.1 scope; §5.1.3 citizen requirements; FCM in software requirements | Planned for visit 3 (V6, in-app part) | | Covers before-collection alerts, vehicle approaching, and report status updates |
| S-2 | 2083-08-15 (Mangsir 15) | Track GPS more accurately | §5.1.3 driver requirement "share the vehicle's location through GPS"; §4.2 limitation on GPS accuracy | **In progress** | Citizen reports and driver tracking (V5), 2026-12-14 | Citizen reports use high-accuracy GPS, store the accuracy radius with each report, and warn the citizen when it is worse than 50 m. Driver tracking (V5) is built: high-accuracy mode, readings every ~5 s / 10 m, readings worse than 30 m dropped on the phone and the server, impossible jumps (> 90 km/h after allowing for both accuracy radii), out-of-order, stale and future readings dropped; every reading is stored with its reason so the admin portal shows the raw and filtered track side by side. Since the route module (2026-12-14), only kept readings are used to start a route plan from the vehicle's position and to detect a significant delay. Still to do: snap points to the road with OSRM `match` (T19). Original plan: use high-accuracy location mode; reject readings with poor accuracy; ignore impossible jumps (speed check); snap points to the road with OSRM `match` |

Status values: **Not started**, **In progress**, **Done**, **Dropped** (with the reason).

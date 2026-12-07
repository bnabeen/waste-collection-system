# SmartWaste admin portal

A runnable React + TypeScript frontend based on the supplied Smart Waste Collection System Figma file. All seven admin screens are implemented.

**Sign-in and the Users page are connected to the SafaiRoute API** (`../backend`, see its README): start the backend first. Users lists every account — residents who registered in the mobile app, invited staff and administrators — and refreshes every 15 seconds. Admins invite staff (an invitation link is shown to share), change role and ward, and suspend or reactivate accounts. Invited staff open the link at `/invite/<token>` to set a password. The other pages still use local demo data.

## Run on Windows

Use PowerShell in this folder (VS Code → File → Open Folder → `admin-portal`):

```powershell
Set-Location 'C:\Users\infon\.codex\.chatgpt-projects\g-p-6b0d04fc728c819194a34aad47307942\admin-portal'
npm ci
npm run dev
```

Open <http://127.0.0.1:5173> and sign in with the seeded admin account from `backend/README.md`. Vite proxies `/api` to `http://127.0.0.1:4000` (override with the `API_URL` environment variable). Stop with Ctrl+C. The installed Node 22.13.1 is supported; use Node 22.12+ or a newer supported LTS release. Dependencies are pinned by `package-lock.json`. Inter font files and all Figma SVGs are bundled locally, so the running app does not depend on a font CDN or temporary Figma URLs.

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm run preview
```

Preview serves the production build at <http://127.0.0.1:4173>. Playwright starts its own development server, replaces the API with an in-memory mock (`tests/mockApi.ts`) and writes screenshots to `test-results/screenshots/`. Build output is in `dist/`.

## Screens and interactions

| URL | Figma frame | Functionality |
| --- | --- | --- |
| `/` | Overview `1:812` | Sample metrics, seven-day chart, latest reports, attention links |
| `/reports` | Reports `1:917` | Search, ward/status filters, select report by ID, assign team, resolve, export |
| `/collections` | Collections `1:991` | Date/ward/status filters, select schedule by ID, add/edit schedule, export |
| `/routes` | Routes `1:1075` | Route selection, schematic map, vehicle/team assignment, simulated optimization, filters, export |
| `/users` | Users `1:1165` | Search, filters, select account by ID, add staff, edit role/status, export |
| `/analytics` | Analytics `1:1236` | Sample chart/metrics, area/status table filters, export |
| `/settings` | Settings `1:1333` | Manage service areas/categories, reminders/access preferences, save, reset demo |

Table IDs are keyboard-accessible selection buttons. When no ID has been selected, the first visible row is the target of the detail/edit actions. Empty results disable relevant editing actions. Dialogs use native focus trapping, Escape cancellation and restore focus to the trigger. Navigation identifies the current page, form fields are labeled, charts have text alternatives, and a skip link is available.

The desktop reference is 1440 × 900. At narrower widths, cards wrap and the sidebar becomes a menu below 700px. Tables scroll inside their own region to preserve readable columns. Breakpoints also support tablet layouts. Source design colors, spacing, dimensions and typography are centralized in `src/styles.css`.

## Demo assumptions and limitations

- Records and service areas are fictional. Changes persist in this browser's local storage, across reloads and route navigation. Other browsers do not share them. Settings → About this demo → Reset demo data restores the original records. Do not store sensitive data here.
- The Figma metric cards, attention counts and analytics are independent sample snapshots, not aggregates of the three editable example rows. They intentionally remain unchanged when a row is edited. The analytics period is limited to the supplied seven-day sample; ward/status filters affect the detailed table/export.
- The reference collection date is **1 December 2026**, retained to match Figma rather than inferred from the machine clock. New schedules use the selected date.
- The map reproduces the original five SVG layers and labels. It is illustrative, not GPS tracking. Selecting a route updates its assignment and stop counts; the same schematic remains. Optimize route saves a simulated optimization flag; no route solver runs.
- Permissions and reminder settings are local preferences. There is no real authentication, authorization enforcement, staff invitation or notification delivery.
- Ward C exists in Figma's collection samples even though Settings initially lists only Ward A and Ward B; the filter preserves access to Ward C.
- Missing workflows in Figma (forms, validation, empty states, menu, feedback) are implemented as accessible extensions using the same visual language.
- No environment variables are needed. An environment example is intentionally unnecessary until a real API is wired in. No external icon service is required: the exact Figma active/default SVG icons are saved under `public/assets/`.

## Prepare for a backend

`src/data.ts` defines the typed domain models. `src/api.ts` exports an `AdminRepository` interface and a local storage implementation. Replace that implementation with authenticated API calls and server validation; retain the UI model shapes or translate DTOs in the adapter. The current adapter saves the entire demo state, appropriate for one local user only. A real service should expose per-resource operations and handle concurrent edits.

Suggested API resources: reports (list, assign, resolve), collections (list by date, create, edit), routes (list, assign vehicle, optimize), users (list, create, update permissions), settings (get/update), analytics (period/ward aggregates). Add server-owned IDs, authorization, pagination, loading/error states and conflict handling with that integration. Secrets must stay on the server; Vite client environment values are public.

For production static hosting, configure a fallback to `index.html` for browser routes. Serve the contents of `dist/`, not the development server. See `VALIDATION.md` for observed checks and visual verification.

## Project layout

- `src/App.tsx` — routed pages and mock workflows
- `src/components.tsx` — reusable cards, table, chart, buttons and dialog
- `src/data.ts`, `src/api.ts` — sample records, types and replaceable persistence adapter
- `src/styles.css` — design tokens and responsive styles
- `public/assets/` — original Figma SVG icons and map layers
- `src/data.test.ts` — filtering and CSV safety tests
- `tests/portal.spec.ts` — browser workflows, keyboard and responsive checks

The parent `sources/` and synced project instructions were preserved. The workspace originally contained no frontend or Git repository; this project is isolated in `admin-portal/`.

# SmartWaste admin portal

A runnable React + TypeScript frontend based on the supplied Smart Waste Collection System Figma file. All seven admin screens are implemented.

**Sign-in and the Users page are connected to the SafaiRoute API** (`../backend`, see its README): start the backend first. Users lists every account — residents who registered in the mobile app, invited staff and administrators — and refreshes every 15 seconds. Admins invite staff (an invitation link is shown to share), change role and ward, and suspend or reactivate accounts. Invited staff open the link at `/invite/<token>` to set a password. So do Reports, the collection zones on Settings and live vehicle tracking on Routes. The portal holds **no demo data**: pages whose backend module does not exist yet (Collections, Analytics, route planning) say "Not built yet".

## Run on Windows

Use PowerShell in this folder (VS Code → File → Open Folder → `admin-portal`):

```powershell
Set-Location admin-portal   # from the repository root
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
| `/` | Overview `1:812` | Links to the live pages; dashboard figures come with scheduling and routing |
| `/reports` | Reports `1:917` | Live: search, ward/status filters, verify, reject, assign, close, priority score, export |
| `/collections` | Collections `1:991` | Not built yet |
| `/routes` | Routes `1:1075` | Live vehicle tracking (raw and filtered track); route planning not built yet |
| `/users` | Users `1:1165` | Live: search, filters, invite staff, edit role/ward/status, export |
| `/analytics` | Analytics `1:1236` | Not built yet |
| `/settings` | Settings `1:1333` | Live collection zones and locations on a map |

Table IDs are keyboard-accessible selection buttons. When no ID has been selected, the first visible row is the target of the detail/edit actions. Empty results disable relevant editing actions. Dialogs use native focus trapping, Escape cancellation and restore focus to the trigger. Navigation identifies the current page, form fields are labeled, charts have text alternatives, and a skip link is available.

The desktop reference is 1440 × 900. At narrower widths, cards wrap and the sidebar becomes a menu below 700px. Tables scroll inside their own region to preserve readable columns. Breakpoints also support tablet layouts. Source design colors, spacing, dimensions and typography are centralized in `src/styles.css`.

## Limitations

- There is no sample data and nothing is stored in the browser. Earlier builds kept demo records under the `localStorage` key `smartwaste-demo-v1`; the portal deletes that key after sign-in.
- Collections, Analytics and route planning wait for their backend modules (fleet, scheduling, routing, statistics; see `../PROGRESS.md`).
- Missing workflows in Figma (forms, validation, empty states, menu, feedback) are implemented as accessible extensions using the same visual language.

For production static hosting, configure a fallback to `index.html` for browser routes. Serve the contents of `dist/`, not the development server. See `VALIDATION.md` for observed checks and visual verification.

## Project layout

- `src/App.tsx` — session gate, routing, Overview links and "Not built yet" placeholders
- `src/http.ts` — API client and DTO types; `src/reports.tsx`, `src/users.tsx`, `src/zones.tsx`, `src/tracking.tsx` — the live pages and panels
- `src/components.tsx` — reusable cards, table, buttons, CSV download and dialogs
- `src/csv.ts` — CSV serialization (with `csv.test.ts`)
- `src/styles.css` — design tokens and responsive styles
- `public/assets/` — original Figma SVG icons
- `tests/portal.spec.ts` — browser workflows, keyboard and responsive checks

The parent `sources/` and synced project instructions were preserved. The workspace originally contained no frontend or Git repository; this project is isolated in `admin-portal/`.

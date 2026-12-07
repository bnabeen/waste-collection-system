# Validation record

Validated on Windows on 30 November 2026, using Node 22.13.1, npm 10.9.2 and Playwright Chromium 159.

## Results

| Check | Observed result |
| --- | --- |
| `npm ci` | Clean reinstall from the lockfile succeeded |
| `npm run build` | Strict TypeScript compilation and Vite production build passed |
| `npm test` | 3 unit tests passed |
| `npm run test:e2e` | 8 browser tests passed |
| `npm audit` | 0 vulnerabilities reported |
| Browser errors | No uncaught JavaScript errors on all seven pages |
| Local assets | All visible SVGs load from local files and retain intrinsic desktop dimensions |
| Responsive overflow | No document overflow on any page at 768px or 390px |

The browser suite verifies report search/filter/selection, assignment, resolution and reload persistence; schedule creation/editing/date filtering/CSV download; route selection and vehicle assignment; simulated optimization; staff creation and permission updates; saved settings/service areas; dialog keyboard focus wrapping, Escape and focus restoration; and all seven navigation destinations.

Unit tests verify combined filters and CSV escaping/formula neutralization. The unit and browser suites are separated so Vitest does not attempt to execute Playwright tests.

## Visual review

Retrieved high-fidelity Figma design context and screenshots for Overview `1:812`, Reports `1:917`, Collections `1:991`, Routes `1:1075`, Users `1:1165`, Analytics `1:1236`, and Settings `1:1333` before implementation. No design frames were changed.

Compared rendered desktop pages with the reference screenshots: sidebar dimensions/navigation spacing, main content offset, green/white colors, Inter weights, card geometry, table columns, chart bars and route schematic layers. Reviewed representative tablet and mobile screenshots as well. Corrected table column offsets, explicit SVG dimensions, search placeholder clipping, accessible form labels, and dialog focus behavior during validation.

The browser suite saves 21 screenshots under `test-results/screenshots/`: all seven pages at 1440 × 900, 768 × 1024 and 390 × 844. This is a manual visual comparison supported by image-loading, geometry and overflow assertions, not an automated pixel-diff certification.

All 20 original SVG files are non-empty. The rendered icon geometry is 24 × 24; the five map layers use their original root dimensions and Figma offsets. `public/assets/README.md` records their callsites, design slots and dimensions. At narrow mobile widths the map viewport crops the fixed schematic rather than distorting its layers.

## Intentional differences and remaining limits

- Static Figma pills are interactive inputs, selects and buttons. Native date formatting follows the browser locale while the underlying reference date remains `2026-12-01`.
- Added accessible dialogs, loading/error/empty states, save feedback, mobile navigation and a collapsed demo explanation/reset control, because those states were not supplied in Figma.
- Dashboard totals, attention counts and analytics are the independent Figma sample snapshot. Editable record changes do not recompute those figures. Analytics only supplies the seven-day sample.
- No backend, authentication, server authorization, live map, route solver, email invitations or notifications are connected. The API adapter and domain types are ready for replacement; details are in `README.md`.
- Tested Chromium on Windows. Firefox, WebKit, physical mobile devices and a full screen-reader audit were not run.
- No remaining blocker for running the requested frontend demo. Real operations require the future backend integration.

The original workspace had no application or Git repository. Implementation is isolated in `admin-portal/`; synced reference files under the parent `sources/` were not modified.

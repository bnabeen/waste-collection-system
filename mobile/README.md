# SafaiRoute mobile app

Resident and collector app for **SafaiRoute: Citizen-Centric Smart Waste Collection and Dynamic Route Management System**.
React Native + Expo SDK 58, TypeScript strict, Expo Router.

> Status: all 18 Figma screens built. **Sign-in, registration and sign-out use the SafaiRoute API**
> (`backend/`); schedules, reports, routes and stops are still local mock data until those backend modules exist.

## Run

Start the backend first (see [`backend/README.md`](../backend/README.md)), then:

```powershell
Set-Location mobile
npm install
npx expo start
```

Press `w` for web, or scan the QR code with Expo Go. The app opens on **Welcome**.

- **API address:** in development the app calls port 4000 on the computer running Metro, so a phone on the
  same Wi-Fi works with Expo Go. For another server set `EXPO_PUBLIC_API_URL` (see `.env.example`).
- **Accounts:** create a resident account in the app, or use the seeded accounts listed in the backend README.
  Collector accounts are created by an administrator (admin portal → Users → Add staff account → invitation link).
  Administrator accounts are refused in the app and use the admin portal.
- **Session:** the session token is stored with `expo-secure-store` (never AsyncStorage) and sent as a bearer
  token. In the web build it is kept in memory only, so reloading the page signs you out.
- **Reset password** is not available yet (needs SMS/email delivery); the screen says so.

| Route | Screen (Figma frame) |
| --- | --- |
| `/welcome`, `/sign-in`, `/create-account`, `/reset-password` | Shared auth screens (1:14, 1:38, 1:66, 1:99) |
| `/resident` | Home (1:122) |
| `/resident/schedule` | Schedule (1:168) |
| `/resident/schedule/vehicle` | Live collection vehicle (no Figma frame; built from theme tokens) |
| `/resident/report` | Report issue (1:233) |
| `/resident/report/mine` | My reports (1:280) |
| `/resident/report/[id]` | Report details (1:326) |
| `/resident/profile` | Profile (1:415) |
| `/resident/profile/notifications` | Notifications (1:374) |
| `/collector` | Today (1:461) |
| `/collector/route` | Route (1:510) |
| `/collector/route/stop/[id]` | Stop details (1:572) |
| `/collector/route/confirm/[id]` | Confirm collection (1:628) |
| `/collector/route/problem/[id]` | Report problem (1:674) |
| `/collector/history` | History (1:718) |
| `/collector/profile` | Profile (1:766) |

Detail screens sit in a stack inside their tab, so the tab bar stays visible and highlights the
right tab (as in Figma). Pressing the active tab again returns to the top of its stack.

Checks: `npm run typecheck` and `npx expo lint`.

## Structure

```text
src/
  app/            routes (Expo Router): (auth)/, resident/, collector/
  components/ui/  reusable components built from the Figma symbols
  components/navigation/  tab bar options, header-less tab stack
  hooks/          usePhotoPicker
  lib/            status labels, stop helpers, form validators
  mocks/data.ts   mock data copied from the Figma frames
  api/            API client, auth endpoints, secure token storage
  store/appStore.ts  session (from the API) + mock reports, notifications, stops
  theme/theme.ts  all colours, spacing, radii, sizes, typography
assets/figma/     original SVG exports from Figma (icons, illustrative map)
```

Routes live in `src/app/` because that is the SDK 58 template convention.
Resident and collector screens use the path segments `/resident/...` and `/collector/...`
rather than `(resident)` / `(collector)` groups: both roles have a `profile` tab, and two groups
containing the same file name resolve to the same URL in Expo Router.

## Design source

Figma: *Smart Waste Collection System — UI/UX* (file `dM570xMu2qJyM4H5cAoNGx`). Token values were read from
frames Resident / Home `1:122`, Report issue `1:233`, Collector / Today `1:461`, Stop details `1:572`
and symbols Button / Primary `1:2`, Button / Secondary `1:4`, Field / Input `1:6`, Card / List item `1:10`.

| Component | Figma source |
| --- | --- |
| `Button` (primary / secondary) | `1:2`, `1:4` |
| `TextField`, `SelectField` | `1:6` |
| `ListItemCard` | `1:10` |
| `HeroCard` | `1:136` (Next collection), `1:475` (Shift) |
| `StatusChip` | `1:141`, `1:482`, `1:586` |
| `PhotoPickerCard` | `1:255` |
| `AppHeader` / `BrandMark` | `1:127`, `1:133` (renamed SmartWaste → SafaiRoute) |
| Tab bar | `1:153`, `1:495` and `Icon / *` components |

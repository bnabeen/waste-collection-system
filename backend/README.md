# SafaiRoute API — authentication slice

Built from [`backend-foundation.md`](../backend-foundation.md): Node 22, TypeScript, Express 5, Prisma 6, PostgreSQL 16,
Zod, argon2, cookie sessions, pino. This first slice covers **accounts and sign-in only** for all three
user types (resident, collector, administrator) and connects the admin portal and the mobile app.
Fleet, scheduling, routes, reports, notifications and analytics are not built yet.

## Run (PowerShell, inside `backend/`)

Docker Desktop must be running.

```powershell
Copy-Item .env.example .env
```

```powershell
npm install
```

```powershell
npm run db:up
```

```powershell
npx prisma migrate dev
```

```powershell
npm run db:seed
```

```powershell
npm run dev
```

The API listens on `http://localhost:4000` (health check: `/health`). Browse the tables with `npx prisma studio`.
Tests use the separate `smartwaste_test` database: `npm test`.

**Seeded accounts** (password = `SEED_PASSWORD` in `.env`): `admin@safairoute.local` (ADMIN, all wards),
`collector@safairoute.local` (COLLECTOR, Ward A), `resident@safairoute.local` / `9800000001` (RESIDENT, Ward A).

## Database (migration `auth_init`)

| Table | Purpose |
| --- | --- |
| `organizations` | Operating municipality (time zone `Asia/Kathmandu`) |
| `service_areas` | Wards (seed: Ward A, B, C) |
| `users` | Every account: residents, collectors, supervisors, admins. `status` INVITED / ACTIVE / SUSPENDED, `version` for optimistic locking |
| `role_assignments` | Role + scope: ORGANIZATION-wide or one SERVICE_AREA |
| `sessions` | SHA-256 hash of each session token, expiry, revocation, IP, user agent |
| `invitations` | Single-use staff invitation links (hash only) |
| `audit_events` | Login, registration, invitation, access and status changes |

Extra CHECK constraints (in `migration.sql`): role scope matches its area, email or phone present,
email stored lower-case, a password is required for every non-invited account.

## Endpoints (`/api/v1`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `POST /auth/register` | Public (rate limited) | Resident self-registration: name, phone, ward, password |
| `POST /auth/login` | Public (rate limited) | Email or phone + password. `client: "web"` sets the HttpOnly `sw_session` cookie; `client: "mobile"` returns the token once |
| `POST /auth/logout` | Signed in | Revoke the session, clear the cookie |
| `GET /me` | Signed in | Account, roles and service area |
| `GET /service-areas` | Public | Active wards (id, code, name) for the registration form |
| `GET /users` | Admin; supervisor (own areas) | List with `q`, `role`, `status`, `serviceAreaId`, cursor pagination (`limit` ≤ 100) |
| `POST /staff-invitations` | Admin | Create an INVITED collector / supervisor / admin and a 72-hour invitation link |
| `POST /users/{id}/invitations` | Admin | New link for a pending invitation |
| `GET /invitations/{token}` | Link holder | What the accept page shows |
| `POST /invitations/{token}/accept` | Link holder | Set password, account becomes ACTIVE |
| `PATCH /users/{id}/access` | Admin | Change role and ward (`expectedVersion` required; signs the user out) |
| `POST /users/{id}/suspend`, `/reactivate` | Admin | Suspend (revokes sessions) or reactivate (`expectedVersion` required) |

Errors use the design's envelope `{ "error": { "code", "message", "requestId", "details" } }`
(401 `UNAUTHENTICATED` / `INVALID_CREDENTIALS`, 403 `FORBIDDEN`, 409 `VERSION_CONFLICT` / `ACCOUNT_EXISTS` /
`LAST_ADMIN`, 422 `VALIDATION_FAILED` with field details, 429 `RATE_LIMITED`).

Safety rules enforced: generic login error with equal timing for unknown accounts, origin check on
state-changing requests, admins cannot change their own access, the last active admin cannot be removed
or suspended, access changes and suspension revoke the user's sessions.

## Where this differs from `backend-foundation.md`

1. **Email is optional, phone is unique.** The mobile "Create account" screen registers residents by phone
   number only, so `users.email` is nullable and `(organization_id, phone)` is unique. A CHECK requires one of them.
2. **Mobile sessions use a bearer token.** The design uses an HttpOnly cookie. The mobile app cannot rely on
   cookies, so `client: "mobile"` returns the same opaque session token once; the app keeps it in
   `expo-secure-store` and sends `Authorization: Bearer …`. Same `sessions` table, same revocation. Mobile
   sessions last 30 days, web sessions 12 hours. (The pasted mobile spec asked for JWT access + refresh tokens;
   the design's revocable server sessions were kept instead.)
3. **Resident self-registration** (`POST /auth/register`) is added; the design's catalog lists only staff invitations.
4. **`invitations.user_id`** links an invitation to the INVITED user row, so admins see invited staff in Users at once.
5. **Invitation links are shown to the admin** instead of being emailed, because the notifications module
   (Mailpit / nodemailer) is not built yet. Mailpit is left out of `docker-compose.yml` for now.
6. **`GET /service-areas` is public** and read-only, because registration needs the ward list before sign-in.
7. **Role changes replace the assignment** (old one recorded in `audit_events`) instead of closing it with `effective_until`.
8. **Password reset is not implemented** (needs SMS/email delivery). The app's Reset password screen says so.
9. Single organization: sign-in looks up the email or phone without an organization selector.

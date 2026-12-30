# The Loop backend

## Local configuration

Copy `.env.example` to `.env`. Set either `DATABASE_URL` (hosted PostgreSQL, such as Supabase) or the `PG*` values (local PostgreSQL), and use separate random values of at least 32 bytes for `JWT_SECRET` and `REFRESH_TOKEN_PEPPER`. When `DATABASE_URL` is set, the server uses SSL. Encode special characters in the URL password: `@` becomes `%40` and `#` becomes `%23`. If IPv4 is needed, use the Supabase session pooler host. `.env` is ignored by Git. Do not use the example placeholders as runtime secrets.

Run `npm run db:migrate` before provisioning accounts. Synthetic departments and SLA reference rows can be loaded with `npm run db:seed`.

For local demo accounts, set distinct 12–72 byte values for `DEMO_CITIZEN_PASSWORD`, `DEMO_CITIZEN2_PASSWORD`, `DEMO_OFFICER_PASSWORD`, `DEMO_MSEDCL_OFFICER_PASSWORD`, `DEMO_ASSIGNER_PASSWORD`, and `DEMO_OVERSIGHT_PASSWORD` in the ignored `.env`, then run `npm run auth:provision-demos`. Passwords are bcrypt-hashed and are not printed. The command is development-only, preserves compatible existing accounts, and fails safely on account/profile mismatches. Remove or retain the local values as appropriate for the demo; they are not source-controlled.

### Synthetic demo cases

Run `npm run db:seed-demo` (development only) after `auth:provision-demos` to load 42 synthetic grievances, 7 per department, covering all 7 categories and all 6 lifecycle statuses. The seed also creates assignments, a cross-department transfer, officer actions, resolution attempts, citizen verifications, disputes, rework after a dispute, evidence files, notifications, audit events, open and closed escalations, and enough history in the last three months for the public transparency totals to show without suppression.

The script is idempotent. If the demo tracking IDs already exist, it stops without changes. Demo tracking IDs run from `GR-<year>-90001` to `GR-<year>-90042`. Useful examples: `GR-<year>-90004` (awaiting verification, citizen Priya), `GR-<year>-90005` (disputed), `GR-<year>-90011` (transferred from WSB to PMC), `GR-<year>-90019` (disputed then accepted after rework), `GR-<year>-90028` (verified, with closed escalations).

## Authentication API

Responses use `{ "data": ... }` for success and `{ "error": { "code", "message", "details", "requestId" } }` for errors. Login errors do not disclose whether an account exists.

### `POST /api/auth/login`

Request:

```json
{ "email": "citizen.demo@the-loop.invalid", "password": "<local demo password>" }
```

Returns a 15-minute access JWT and safe user fields in JSON. The opaque seven-day refresh token is set only in the `loop_refresh` HttpOnly cookie, scoped to `/api/auth` and SameSite Strict. The cookie is Secure in production. Login is limited to five attempts per IP per 15 minutes.

### `POST /api/auth/refresh`

Send the refresh cookie and an `Origin` matching `FRONTEND_ORIGIN`; do not include a request body. Returns a new access JWT and rotates the refresh cookie. A previously rotated token is rejected and revokes its session.

### `POST /api/auth/logout`

Send the refresh cookie and matching `Origin`; do not include a request body. Revokes the session and clears the cookie. Repeated logout is safe.

### `GET /api/auth/me`

Send `Authorization: Bearer <access JWT>`. Returns the live server-side role and safe user profile fields. Each request verifies that the associated session remains active.

## Authorization middleware

`authenticate()` validates JWT signature, issuer, audience and expiry, then checks the backing session and current account state. `requireRoles(...roles)` enforces explicit route roles. `requireGrievanceAccess()` supports citizen ownership, the currently assigned officer, explicitly enabled assigner access, and explicitly enabled read-only oversight. Unauthorized private grievance IDs return 404. Oversight access is denied for mutation methods.

## Database checks

`npm run auth:test` and `npm run db:test` create generated temporary schemas in the configured database, run migrations there, and drop only those schemas. They do not reset the development schema. `npm run db:migrate` applies forward-only migrations; there is no reset command.

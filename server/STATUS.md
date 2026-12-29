# Backend baseline status

Date: 2026-12-29
Branch: `backend-foundation`
Commit: `25ecab3` ("feat: improve startup readiness and cross-tab auth")

This file records the state of the backend before Phase 2 work starts.

## Stack

- Node.js, Express 4, PostgreSQL (`pg`), JWT, bcryptjs, multer, cookie-parser, cors, express-rate-limit.
- Frontend: React 18, Vite 6, Tailwind 3.4, in the repository root.

## Migrations (`server/migrations`)

1. `001_initial_schema.sql`: users, citizens, departments, officers, sla_rules, grievances, assignments, officer_actions, resolution_attempts, citizen_verifications, disputes, evidence, notifications, audit_events, escalations.
2. `002_lifecycle_clock_guards.sql`: guards for lifecycle times.
3. `003_refresh_token_history.sql`: refresh token history.
4. `004_grievance_category_routing.sql`: category to department routing.
5. `005_optional_dispute_explanation.sql`: optional dispute explanation.

Migrations are forward-only. There is no reset command.

## Roles

`CITIZEN`, `OFFICER`, `ASSIGNER`, `OVERSIGHT`.

## Routes

- `/api/auth`: `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, plus development-only `GET /demo-accounts` and `POST /demo-login` for the prototype account picker.
- `/api/grievances`: `POST /` (create), `GET /mine`, `GET /:grievanceId`, `POST /:id/verification`, `POST /:id/disputes`, `POST /:id/evidence`.
- `/api/assignments`: `GET /unassigned`, `GET /officers`, `POST /:grievanceId/assign`.
- `/api/officer`: `GET /grievances`, `GET /grievances/:id`, `POST /grievances/:id/actions`, `POST /grievances/:id/resolution-attempts`, `POST /grievances/:id/evidence`.
- `/api/notifications`: `GET /`, `POST /:id/read`, `POST /read-all`.
- `/api/public/grievances/:trackingId`: public tracking.
- `/api/public/transparency`: public transparency data.
- `/api/evidence/:id`: evidence file retrieval.
- `/api/health`: health check, includes database readiness.

## Seed data

Departments: PMC, WSB, MSEDCL, SWD, TP, GA.

SLA categories: roads (168h, PMC), water (72h, WSB), electricity (48h, MSEDCL), garbage (48h, SWD), traffic (120h, TP), posters (72h, PMC), other (168h, GA, named "Uncategorised default").

Migration `006_illegal_posters_category.sql` adds the `posters` route and renames the `other` rule.

Frontend: restored from `main` to match the earlier preview site. Phase 3 connected one-click demo sign-in, live public tracking, live grievance filing, live Officer workspace with evidence upload, live Profile complaints and notifications, live Complaint Details with citizen verify/dispute, live Assigner workspace with escalations, and live Transparency. Phase 4 removed the remaining local demo data and simulation buttons from citizen pages: Track, Complaint Details, Profile and Home now use live data only, and guests see sign-in prompts.

Auto-routing: `POST /api/grievances` accepts an optional `autoAssign: true` flag (the filing UI sends it). The server then assigns the case to the first active officer of the routed department, using an active ASSIGNER/ADMIN as the assignment actor. It starts the SLA clock, writes the ASSIGNED audit event and notifies the officer. If no officer or actor exists, the case stays FILED.

Demo accounts: `server/src/auth/demoAccounts.js` is the shared list (two citizens, officers for PMC, WSB, MSEDCL, SWD, TP and GA, assigner, oversight). `auth:provision-demos` creates or updates them with friendly display names. `GET /api/auth/demo-accounts` lists them and `POST /api/auth/demo-login` signs in with `{ account: key }`. Both routes return 404 in production.

Notifications: implemented. Events create rows for the officer on assignment, transfer, and citizen response, and for the citizen on officer action and resolution attempt. Routes: `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`.

Escalations: implemented. `runOverdueCheck` creates department SLA, dispute follow-up and verification reminder escalations, avoids duplicates, and closes escalations when the condition ends. A verification reminder opens when a resolution attempt is still waiting for the citizen after 24 hours. It notifies the citizen once and closes when the citizen accepts or disputes. Assigner routes: `GET /api/assignments/escalations`, `POST /api/assignments/escalations/check`. The server runs a timer controlled by `ESCALATION_CHECK_INTERVAL_MS` (default 300000, set 0 to disable).

Demo cases: `npm run db:seed-demo` (development only, idempotent) loads 42 synthetic grievances, 7 per department, covering all categories and all statuses. It includes assignment and transfer history, officer actions, resolution attempts, disputes, rework, citizen verification, evidence files, notifications, audit events, open and closed escalations, and three months of history for the transparency charts. Demo tracking IDs are `GR-<year>-90001` to `GR-<year>-90042`.

## Baseline checks

| Check | Result |
| --- | --- |
| `npm run build` (frontend) | Pass |
| `node --test src/api/publicTracking.test.js src/api/sessionCoordination.test.js` | Pass, 12 tests |
| `npm --prefix server run db:test` | Pass, 14 assertions (Supabase, isolated schema) |
| `npm --prefix server run auth:test` | Pass, 40 assertions (Supabase, isolated schema) |
| `npm --prefix server run api:test` | Pass, 168 assertions (Supabase, isolated schema) |

## Database setup

- Database: Supabase PostgreSQL, connected through `DATABASE_URL` in `server/.env` with SSL enabled.
- Migrations, seed, and demo accounts are applied.
- `server/.env` is ignored by Git and holds local secrets.

## Current state

- Home stat cards show live public transparency numbers: verified closure rate, average time to first resolution attempt, dispute rate and reporting department count.
- Browser check done on desktop and phone width for guest, citizen, assigner and officer accounts.
- Release steps that need a decision: merge `backend-foundation` to `main`, host the backend publicly, publish production, and rotate the Supabase database password.

# QueueSmart Backend

Node.js + Express with PostgreSQL persistence. Accounts, places, saved places, services, queues, queue entries, notifications and sessions are all stored in the database.

```bash
cd backend
npm install
npm run dev        # http://localhost:4000
npm test
npm run coverage   # report in coverage/lcov-report/index.html
```

Or run everything from the repo root with `docker compose up -d`.

Demo accounts, places and services are loaded on startup from `src/demo.js`. Demo join codes: `123456` (Student Services Center), `234567` (Main Street Tire Shop), `345678` (Eastside Health Clinic).

Demo user logins (all use password `demo-pass-123`): `user@queuesmart.test` (Maya Robinson), `user2@queuesmart.test` (Jordan Lee), `user3@queuesmart.test` (Priya Shah), and `user4@queuesmart.test` (Sam Carter). Each demo user has the Student Services Center saved.

## Example data (seed)

For demos and reports, load six weeks of realistic queue history at the Student Services Center:

```bash
docker compose exec backend npm run seed   # or: cd backend && npm run seed
```

It adds 20 more users (all with password `demo-pass-123`, emails like `liam@queuesmart.test`) and about 700 tickets: weekdays only, busier Mondays, served visits, no-shows, people who left, and tickets removed by staff. It also fills the live queues right now: people waiting at Academic Advising, Financial Aid, Registrar and Counseling Intake (someone being served at the first two), plus the clinic and the tire shop. Every demo user is already in a line, with their "You joined" notification: Maya at Academic Advising, Jordan at Financial Aid, Priya at Counseling Intake and Sam at the tire shop. To show joining live, create a new account or leave the current line first. People being served and everyone else near the front are checked in; the demo users are not, so checking in can be shown live. It runs once; to start over, run `docker compose down -v && docker compose up -d` (this wipes the database) and seed again. The data is generated from a fixed random seed, with dates relative to today.

Deliberate edge cases, so reports and the UI get tested properly (full list at the top of `src/seed.js`):

| Edge case | Where to see it |
|---|---|
| Names with an apostrophe, accents, quotes and a comma (`Liam O'Connor`, `José Núñez`, `Chris "CJ" Johnson`, `Robert Davis, Jr.`) | Reports → Customers, and the CSV (quoted correctly) |
| Noah Kim registered but never joined; Zoe Patel, Ava Rossi, Lucas Brown and Mia Wong only use the clinic and tire shop | Neither appears in the campus report |
| Jordan Lee visits constantly; Ethan Brooks keeps not showing up; Sofia Martinez keeps leaving | Reports → Customers |
| Financial Aid deadline-day rush: waits over 4 hours, people still waiting at closing removed | Reports → Queue history, filtered to Financial Aid |
| 0-minute waits, 1-minute visits, Counseling visits over an hour | Reports → Queue history |
| Staff-raised High priority tickets served ahead of earlier arrivals | Queue history / live Academic Advising line |
| Registrar renamed: old tickets keep the name "Transcripts & Records" | Reports → Queue history |
| Library Help Desk deleted four weeks ago, history kept | Reports → Services shows it as Deleted |
| Career Coaching never had a visitor | Reports → Services shows 0 tickets |

## Files

| File | What it does |
|---|---|
| `src/app.js` | Sets up Express and mounts each module's routes |
| `src/server.js` | Starts the server and loads the demo data |
| `src/demo.js` | Demo accounts, places and services |
| `src/db.js` | PostgreSQL connection |
| `src/userRepo.js` | Accounts, profiles, sessions and saved places |
| `src/placeRepo.js` | Places and saved-place relationships |
| `src/serviceRepo.js` | Services and their queues |
| `src/queueRepo.js` | Queue entries and queue lifecycle |
| `src/data.js` | Leftover from A3 (in-memory notifications); no longer used now that notifications are in the database |
| `src/validation.js` | Field checks: required, type, length, email, password |
| `src/auth.js` | Authentication routes plus `requireAuth` / `requireAdmin` |
| `src/places.js` | Places, join codes and users' saved places |
| `src/services.js` | Service management routes |
| `src/queues.js` | Queue tickets, priority ordering, serving and wait estimates |
| `src/notifications.js` | Notifications sent to users about their tickets |
| `src/seed.js` | Example users and six weeks of queue history (`npm run seed`) |
| `src/reports.js` | Admin report (customers, services, usage statistics) as JSON or CSV |

## Auth API

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/auth/register` | `firstName`, `lastName`, `email`, `password`, `emailMe?`, `role?` (`user` or `admin`), `placeName` (admins only; creates their place) | `201 { user, token }` |
| POST | `/api/auth/login` | `email`, `password`, `role?` (`user` or `admin`) | `200 { user, token }` |
| POST | `/api/auth/logout` | | `204` |
| GET | `/api/auth/me` | | `200 { user }` |

## Places API

Each admin runs one place, created when they register. A place's `id` is a random 6-digit number, and that number is also its join code. A user adds a place to their list by typing the code or by scanning the place's QR code. The QR code is just the `joinLink` below, a front-end link with the code in it.

| Method | Path | Who | Body | Returns |
|---|---|---|---|---|
| GET | `/api/places/code/:code` | anyone | | `200 { place, services }` |
| GET | `/api/places/saved` | signed in | | `200 { places }` |
| POST | `/api/places/saved` | user | `code` | `201 { place, services }` |
| DELETE | `/api/places/saved/:id` | signed in | | `204`, or `404` if the place is not in the list |
| GET | `/api/places/mine` | admin | | `200 { place, joinLink }` |
| PUT | `/api/places/mine` | admin | `{ name }` | `200 { place, joinLink }`; renames the place, the join code stays the same |

## Services API

Each service belongs to the place of the admin who created it. Admins can only change services at their own place.

**Two kinds of priority.** A service's `priority` decides which queues come first: `GET /api/services` and `GET /api/queues/mine` list High services, then Normal, then Low. Within the same priority, the queue whose first person has waited longest comes first (by join time); queues with nobody waiting go last in their group. Staff see the most urgent, longest-waiting queues at the top, and the order updates as people join and are served. A ticket's `priority` (set by an admin, see Queue API) decides who is served next inside one queue.

| Method | Path | Who | Body | Returns |
|---|---|---|---|---|
| GET | `/api/services?placeId=` | anyone | | `200 { services }` |
| GET | `/api/services/:id` | anyone | | `200 { service }` |
| POST | `/api/services` | admin | see fields below | `201 { service }` |
| PUT | `/api/services/:id` | admin | only the fields that change | `200 { service }` |
| DELETE | `/api/services/:id` | admin | | `204`. Past tickets are kept for history; anyone still in line is marked `removed` and gets a notification saying the service is no longer available (mock email too if they opted in). The admin UI asks for confirmation first, saying how many people are in line |

| Field | Rule | Default |
|---|---|---|
| `name` | required text, max 100 | |
| `description` | required text, max 500 | |
| `duration` | required whole number of minutes, 1–480 | |
| `priority` | required: `Low`, `Normal` or `High` | |
| `maxInLine` | whole number, 1–500 | `25` |
| `status` | `Open`, `Paused` or `Closed` | `Open` |
| `opens`, `closes` | `HH:MM` time; closes must be after opens | `09:00`, `16:30` |
| `appointments` | `true` / `false` | `false` |

Send the token as `Authorization: Bearer <token>`.

Passwords are never stored as plain text: each one is hashed with Node's built-in `crypto.scrypt` and a random salt, stored as `salt:hash`, and checked with `crypto.timingSafeEqual` on login. Password hashes and sessions are stored in PostgreSQL.

Errors look like `{ "error": "Validation failed.", "fields": { "email": "Email is required." } }`. Status codes: 400 for invalid input, 401 when not signed in or the password is wrong, 403 for the wrong role, 409 when the email is taken.

## Queue API

Users join an open service with `POST /api/queues/:serviceId/join`, view their active ticket and estimate with `GET /api/queues/me`, and leave with `DELETE /api/queues/tickets/:ticketId`. A user can have one active ticket at a time.

Service, queue, and ticket data is persisted in the `service`, `queue`, and `queue_entry` tables defined in `db/schema.sql`. Deleting a service is a soft delete so completed tickets remain available in history; active tickets are marked `removed`.

Admins can view queues at their place with `GET /api/queues/mine`, call the next person with `POST /api/queues/:serviceId/next`, complete the current ticket with `POST /api/queues/:serviceId/complete`, and mark a no-show with `POST /api/queues/:serviceId/no-show`. Waiting tickets can be reprioritized or reordered within their priority group with `PATCH /api/queues/:serviceId/tickets/:ticketId`, using `{ "priority": "High" }` or `{ "position": 1 }`. New tickets default to `Normal`; equal-priority tickets are served in arrival order.

**Check-in.** Users check in by scanning the place's QR code at the desk: `POST /api/queues/check-in` with `{ "code": "123456" }` (the code inside the QR link; opening the QR link while in line there does this too). It is allowed once 5 or fewer people are ahead (409 otherwise; 400 for another place's code). Someone called with `/next` before checking in has 2 minutes to scan: `GET /api/queues/me` and `GET /api/queues/mine` return the `checkInDeadline`, and when it passes the ticket becomes a `no-show`, the person is notified and the next person is called (checked every 10 seconds by the server and before every queue read). Checking in after being called restarts the visit clock, so wait estimates only count time at the desk. Staff can check in the person being served themselves with `POST /api/queues/:serviceId/arrived`.

Wait estimates use the rule `people ahead × minutes per person`. Minutes per person starts each day as the service's `duration` and learns from real visits: it is the average of today's last 5 served visits (time from "Call next" to "Done"), with the set `duration` filling in until 5 visits exist today. Visits from earlier days are ignored, so every morning starts again from the admin's number. No-shows and people who left are not measured.

| Today's served visits (set duration 15) | Minutes per person |
|---|---|
| none | 15 |
| one visit of 5 min | (5 + 15 + 15 + 15 + 15) / 5 = 13 |
| five or more | average of the last 5 real visits only | Wait = time left for the person being served (minutes per person minus how long they've been there, at least 1) + minutes per person × people waiting ahead, so estimates count down during a visit. `GET /api/queues/mine` also gives `minutesIn` and `minutesLeft` for the ticket being served. Estimates, queue counts, `averageDuration` and `measuredVisits` are also included in `GET /api/services?placeId=...` and `GET /api/queues/mine`. `GET /api/queues/mine` also gives `calledToday` and `averageWaitToday`: how many people were called today and how long they actually waited, on average, from joining to being called (`null` when nobody has been called yet).

## History API

History is queried from the persisted queue entries. Each item has `ticket`, `status`, `serviceName`, `placeName`, `name`, `joinedAt`, `startedAt`, `completedAt` and `waitedMinutes`. Newest first.

| Method | Path | Who | Query | Returns | Shown on |
|---|---|---|---|---|---|
| GET | `/api/history/me` | user | `status?`, `limit?` (1–100, default 50) | `200 { total, history }` | user History page |
| GET | `/api/history` | admin | `status?`, `limit?` | `200 { total, history }` for the admin's place | admin History tab |
| GET | `/api/history/stats` | admin | | `200 { total, waiting, serving, served, left, removed, noShow, averageWaitMinutes }` | admin History tab |

`status` must be one of `waiting`, `serving`, `served`, `left`, `removed`, `no-show`; anything else returns 400.

## Notifications API

Created automatically by the queue and service routes: when a user joins or leaves, when the service they are waiting for is deleted, when they become first in line ("You are next", sent once per ticket), when they are called, served, marked a no-show, or removed by staff. The front end shows them on the user's Home page. Users who ticked "Email me when it's almost my turn" (`emailMe`) also get the "you are next" one by mock email: it is logged by the server and marked `emailed: true`, since no real email is sent yet.

| Method | Path | Who | Returns |
|---|---|---|---|
| GET | `/api/notifications/me` | signed in | `200 { notifications }`, newest first: `{ id, type, message, createdAt, read, emailed }` |
| POST | `/api/notifications/:id/read` | signed in (owner) | `200 { notification }`, or `404` |

## Reports API

The admin **Reports** tab uses this to show a report for their place and to download it. Built from the persisted queue entries, services and user profiles.

| Method | Path | Who | Query | Returns |
|---|---|---|---|---|
| GET | `/api/reports` | admin | `from?`, `to?` (`YYYY-MM-DD`, by join day), `serviceId?`, `format?` (`csv`) | `200 { place, generatedAt, filters, summary, services, customers, visits }`, or a `queuesmart-report.csv` download when `format=csv` |

- `summary`: total tickets, customers, served, left, no-shows, removed, `averageWaitMinutes` (join → called), `averageServiceMinutes` (called → done)
- `services`: each service's details (priority, duration, status, hours) and activity (tickets, served, no-shows, left, average wait). Deleted services show status `Deleted` and keep their history
- `customers`: each customer's participation (visits, served, no-shows, left, last visit)
- `visits`: every ticket in the range, newest first. `serviceName` is the name when the person joined and `currentServiceName` is today's name; after a rename the page and CSV show "Old name (now New name)". Totals and the service filter use the service id, so a renamed service's old and new tickets are counted together

The CSV has the same four sections, separated by blank lines. For a PDF, the Reports tab's **Print / PDF** button prints just the report (nav and filters hidden), so the browser's "Save as PDF" makes the file. Invalid dates, `to` before `from`, or a non-numeric `serviceId` return 400.

## Adding a module

1. Add any new tables to `db/schema.sql` (and `db/schema.dbml`).
2. Create `src/<name>.js` with an Express router (see `src/reports.js`), querying through `src/db.js`.
3. Mount the router in `src/app.js`: `app.use('/api/<name>', require('./<name>').router)`.
4. Protect routes with `requireAuth` and `requireAdmin` from `src/auth.js`.
5. Add tests in `tests/<name>.test.js`. They run against pg-mem with the real schema (see `tests/setup.js`).

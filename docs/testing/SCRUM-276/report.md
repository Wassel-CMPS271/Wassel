# SCRUM-276 hand test: admin transport overview

This is step 4 of the SCRUM-276 pipeline, run on 2026-11-30 (a Monday, so a school day). No code was changed. Findings are ranked in `.claude/pipeline/SCRUM-276/04-review.md`.

## Stack

- **Database:** PostgreSQL 16 in Docker on 127.0.0.1:5440, with `log_statement=all` so statements could be counted. Removed afterwards.
- **API:** the jar from `sh ./mvnw clean verify` on 8090, profile `local`, demo seeder on, rate limit off, ORS blank, Nominatim pointed at a dead port.
- **Web:** `next dev -p 3100` with `NEXT_PUBLIC_API_BASE_URL=http://localhost:8090` **and `BACKEND_URL=http://localhost:8090`**. Without `BACKEND_URL`, the dev CSP `connect-src` allows only `:8080`, and every call fails with "Failed to fetch".
- **Sign-in:** the real two-step sign-in for every role, with the code read from the backend log.
- **Browsers:**
  - claude-in-chrome for the desktop run.
  - Chrome DevTools MCP (isolated contexts) for the viewports, the roles and Lighthouse, because `resize_window` did not change the viewport.
- **Data, all through the real endpoints:**
  - The demo seeder.
  - The head created the routes, the parent reported an absence, and the driver started, confirmed and ended a run.
  - Scale: 1,000 students through `/students/import` (2 x 500), plus 38 vehicles, drivers and routes of 26 students each, for 40 routes.
  - A second school: seeded admin (`SCHOOL_ID` ...0002), an invited head, the set-password link, and that head's own endpoints.
  - No SQL inserts.

## Results (screenshots 01-15 in this folder)

1. **Nav, home card and figures: pass (01-03).**
   - The admin JSON equals the head's `GET /runs` rows minus `id`, `date`, `locationSharing` and `stops`.
   - `figures` equals the head's `transport-totals` `days[0]`, and `studentsOnRoutes` matches.
   - The head's Today screen still renders `runsSample.ts`, so I compared against the head's API instead.
2. **Real run: pass (04, 05).**
   - Parent: Jad absent.
   - Driver: Lea and Omar picked up, then Sara not present. The row shows In progress 2/0/1/1 with 0 waiting.
   - Then drop-offs, with Omar sent twice, and `end` sent twice. The row shows Finished 2/2/1/1 and `runsFinished` 1.
   - The afternoon row shows absent 1.
3. **Day states: pass, with one bug.**
   - Empty today (02), Sunday "no school, no runs" with figures hidden (06), and a past day with no runs and "on routes now" (07).
   - Loading skeleton, with fetch delayed by 4 s (11).
   - Backend stopped gives an alert and "Try again" with no console error (09). After a restart, Try again recovers (10).
   - **Bug (15):** a failed *first* load followed by picking today shows past-day wording, and the field has no `max`.
4. **Dates: pass.**
   - A future date gives a 400 under the field, and the rows are cleared (08).
   - Malformed dates give 400. `0001-01-01` gives 200 (no lower bound).
   - There is no range on the screen by plan, so "max range" and "too long" do not apply.
5. **Roles: pass.**
   - In the browser, the head lands on `/head-of-transport`, the driver on `/driver`, the parent on `/parent`, and a signed-out user on `/login`.
   - The API answers 403 to each of those sessions and 401 with no session. The admin gets 403 on the head's runs.
   - Cross-school, with data in both schools: admin 2 sees only "Other school route", and `?schoolId=` is ignored.
6. **Responsive and keyboard.**
   - At 375, 768 and 1440 the page never scrolls sideways, and the controls are at least 44 px.
   - **Issue:** the table scrolls inside its card below about 1100 px. At 375 only Route, Run and Driver are visible, and State and the counts are hidden (12, 13).
   - The nav links are 36 px.
   - Keyboard order is nav, Day, Today, Refresh. The focus outline is visible and there is no trap.
7. **Console and network.**
   - No page errors.
   - Requests go only to 3100 and 8090.
   - No polling: StrictMode makes two calls on mount in dev, then one per action.
   - No emails, tokens, run ids or other schools' data in responses.
   - Lighthouse: accessibility 100, best practices 100, SEO 75 (meta description).
8. **Performance at 40 routes and 1,000 students** (statements counted in the PostgreSQL log):

| Request | Statements | Time (local) |
|---|---|---|
| Admin overview, 38 routes unopened | 186 | 309 ms first, 194 ms |
| Head `GET /runs` (creates 76 runs) | 215 | 264 ms |
| Head `GET /runs` again | 215 | 206 ms |
| Admin overview, all opened | 185 | 171 ms |
| Head totals, one day | 14 | 80 ms |
| 20 parallel admin overviews | all 200 | 1,050 ms total |

**N+1 (inherited, deferred by the plan's cut list #2):** 160 of the admin read's 185 statements are 4 per route: vehicle, driver and count from `RouteService.listRoutes`, plus the roster from `RunService.buildDay`. The head's read has the same shape plus `createMissing`.

## Write-safety, concurrency and retries

- The admin read never creates runs: 0 stayed 0 after 1 + 8 parallel reads, and 82 stayed 82 after 20 parallel reads.
- 4 head reads racing 4 admin reads all answered 200 and left 4 unique runs, and the admin rows equal the head's.
- Repeated confirmations and a repeated `end` are idempotent.

## Contract impact on open PRs

- #202 (SCRUM-287) and #183 (SCRUM-295) touch none of the ticket's files.
- `origin/develop` has no new commits, and there is no SCRUM-277 branch.
- The change is additive: one new endpoint and one sentence each in `transport-totals.md` and `runs.md`.

## Not covered

- A run for one direction only (reachable only through SQL).
- The GIF is `~/Downloads/scrum-276-admin-overview.gif` (10 MB, includes the sign-in). It is not in the repo.

## Step 5 addendum: after the fixes (2026-11-30)

All 22 findings were dealt with (table in `.claude/pipeline/SCRUM-276/05-fixes.md`). Re-checked by hand in Chrome against the same kind of stack (PostgreSQL 16 on 5440, API on 8090, `next dev -p 3100`, **with `BACKEND_URL=http://localhost:8090` set**, which the dev CSP needs or every call fails with "Failed to fetch"; now also in `frontend/CLAUDE.md`):

- **375 px (screenshot 16):** one card per run with its state and counts, no sideways scroll (`scrollWidth` 375), the admin nav links 44 px tall, Today and Refresh 44 px. The shared Sign out button is 38 px (not changed, shared by every role).
- **1280 px:** the table shows and fits (910 of 910 px, no scroll). Below 1280 the cards show.
- **Failed first load:** with the first requests answered 500, the alert shows and the Day field is disabled (no limit to hold it to). Pressing Today asks again, and the page recovers with `max` set and "students today, each counted once".
- **Refused future day (screenshot 17, 1440 px):** the message under the field no longer moves Today and Refresh; Refresh returns to today and does not send the bad date again.
- **Statements:** the admin overview is a constant 14 statements for 1 route or 8 routes (it was 35 for 8 routes with the per-route route list); `GET /routes` does not grow either. So it no longer grows to the 185 statements measured at 40 routes (not re-measured at that size).

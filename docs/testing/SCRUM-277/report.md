# SCRUM-277 — Real-browser admin check, PR #216

Manual check of `/admin/attendance` as a real admin, against the locally running backend (port 8080) and
frontend (port 3000, `npm run dev`), both already running with `DEMO_DATA_ENABLED=true`. Driven with the
Playwright MCP browser. Signed in as `admin@wassel.local` (local admin seed) and, for the role check, the
demo head of transportation `demo+head@wassel.local`. 2FA codes were read from
`%TEMP%\wassel-backend.log` ("Email to ..."). No backend tests were run against the local database; no
data was written or changed by this check beyond the admin's own reads and one CSV download. The admin's
password was typed but never captured in a screenshot or written to any file.

Server "today" during this check: **2026-12-02** (a `SCHOOL_DAY`, confirmed from
`GET /api/admin/transport-overview`). The seeded demo school has exactly one route, **Hamra**, and 7
attendance/audit rows in total, from two past confirmed runs (2026-11-19 and 2026-11-20); every other
day in range has nothing recorded.

## 1. Nav item and home card — PASS

- Signed-in admin nav (`/admin`): **Transport, Attendance, School times, School calendar, Head of
  transportation, Platform health** — Attendance is the second item, right after Transport, as specified.
- `/admin` home shows the "Attendance and audit" card, second in the list, with the expected text and a
  link to `/admin/attendance`.

## 2. Attendance and Audit tabs load — PASS

- Default range on load was `2026-11-26` to `2026-12-02` (today), learned from
  `GET /api/admin/transport-overview`.
- Attendance tab: no data in the default 7-day window → honest empty state, "Nothing was recorded between
  2026-11-26 and 2026-12-02." No 403, no alert.
- Audit tab: same, empty state, no 403.
- Widening the range to `2026-10-10`–`2026-12-02` surfaced real data in both tabs (7 rows each), fetched
  through `GET /api/head-of-transport/attendance` and `.../attendance/audit` — confirmed by the network
  log these calls answer 200 for the ADMIN session (SCRUM-277/#213 access working as intended).

## 3. Validation — PASS (all four cases, inline, no request sent)

Baseline network calls were captured before each attempt; none of the four produced a new
`/api/head-of-transport/attendance...` request.

| Case | Input | Inline message shown |
|---|---|---|
| 63-day range | `2026-10-01` → `2026-12-02` | "Choose at most 62 days, including both endpoints." |
| From after To | `2026-12-01` → `2026-11-20` | "End date must be on or after start date." |
| Future date | To = `2026-12-15` | "Choose a date that isn't in the future." |
| Missing date | To = (empty) | "Choose a valid end date." |

In every case the previous good data stayed on screen (per the design: a rejected Apply never clears the
list), and the Download CSV button/label kept the last **applied** range, not the invalid draft.

## 4. Route filter — PARTIAL

- **Lists today's routes**: PASS. The select offered "All routes" and "Hamra" (the only route that
  exists in this demo data).
- **Selecting a route reloads from page 0**: PASS. Choosing "Hamra" fired
  `GET .../attendance?...&routeId=fb41338e-...&page=0&size=50` immediately (route filter applies without
  needing Apply), and the 7 rows (all on Hamra) stayed visible.
- **On a day with no routes, the select is disabled with the hint**: **NOT CHECKED.** Today (2026-12-02)
  is a real `SCHOOL_DAY` with one route running both directions, so this state doesn't occur naturally in
  the current demo data, and producing it would mean adding a holiday via `/admin/calendar` — a real write
  against the shared local database beyond what this check was asked to do. This behaviour is covered by
  an automated test instead (`RangeForm`/`page.test.tsx`'s holiday-overview case, added in the last
  review-feedback commit), which is the right place to verify it.

## 5. Paging — NOT CHECKED

The demo data has only 7 attendance/audit rows in total (the full life of the two seeded runs), well under
the page size of 50, so Previous/Next were disabled in both tabs and no second page could be exercised.
Not a defect — there just isn't enough demo data to produce more than one page live. Paging itself is
covered by `page.test.tsx`'s own "paging" describe block with a stubbed 120-row answer.

## 6. Export — PASS

- Clicked **Download CSV** with range `2026-10-10`–`2026-12-02`: downloaded
  **`wassel-transport-2026-10-10_2026-12-02.csv`**. First lines:

  ```
  date,runs,runsFinished,pickedUp,droppedOff,notPresent,absent
  2026-10-10,0,0,0,0,0,0
  2026-10-11,0,0,0,0,0,0
  2026-10-12,0,0,0,0,0,0
  ...
  2026-12-01,0,0,0,0,0,0
  2026-12-02,0,0,0,0,0,0
  TOTAL,8,0,7,0,0,0
  ```
  (One row per day in range plus a `TOTAL` row; 8 runs, 7 picked up over the range, matching the 7
  attendance rows seen above.)
- The label under the button read **"Downloads 2026-10-10 to 2026-12-02"**, matching the applied range.
- Edited the "From date" field to `2026-01-01` **without** pressing Apply: the label stayed
  "Downloads 2026-10-10 to 2026-12-02" (unchanged), and clicking Download CSV downloaded
  `wassel-transport-2026-10-10_2026-12-02.csv` again — the applied range, not the edited draft. Confirmed
  a second time with a different applied range (`2026-11-20`–`2026-12-02`): label and downloaded file both
  tracked the applied range, never the draft.

## 7. Times — PASS

- Audit entries are labelled exactly **"Time recorded by the server: ..."**.
- Checked the displayed time against the raw API response for the same row:
  `pickedUpAt: "2026-11-20T10:27:24.633356Z"` (UTC) displayed as **"20 Nov 2026, 12:27"**, and
  `"2026-11-19T21:09:35.814454Z"` displayed as **"19 Nov 2026, 23:09"**. Both are exactly UTC+2, which is
  Beirut's offset in early December (no DST then) — times are correctly shown in Beirut local time.

## 8. Layout — PASS

No horizontal scroll at any width (`document.documentElement.scrollWidth === clientWidth` at all three).

- **360px**: cards (no table in the layout), full-width stacked nav/sidebar above the main content.
  Screenshot: `admin-attendance-360.png`.
- **768px**: still cards (table switch is at `xl`, i.e. above 768px), sidebar docked left, content on the
  right. Screenshot: `admin-attendance-768.png`.
- **1280px**: table appears (`Student | Date | Run | Route | Status | Not present | Picked up | Dropped
  off` columns). Screenshot: `admin-attendance-1280.png`.
- **Measured button/control heights** (`getBoundingClientRect().height`), at 360px — every control in
  `<main>` plus every admin nav link:

  | Control | Height |
  |---|---|
  | From date input | 44px |
  | To date input | 44px |
  | Route select | 44px |
  | Show records | 44px |
  | Attendance tab | 44px |
  | Audit tab | 44px |
  | Previous | 44px |
  | Next | 44px |
  | Download CSV | 44px |
  | Nav: Transport / Attendance / School times / School calendar / Head of transportation / Platform health | 44px each |

  (One duplicate Previous/Next pair measured 0px at 360px — that's the desktop table's own `Pager`
  instance, which is in the DOM but hidden by CSS below the `xl` breakpoint, exactly as documented; not a
  bug.) Re-measured the same controls at 1280px: all still 44px.

## 9. Keyboard use — PASS

- **Tab order** from a fresh focus on "From date": From date → To date → Route → Show records (each
  native date input takes 3 Tabs internally for its month/day/year segments before moving on — expected
  browser behaviour, not an app issue).
- **Arrow keys on tabs**: with focus on the "Attendance" tab, `ArrowRight` moved focus and selection to
  "Audit" (`aria-selected="true"`); `ArrowLeft` moved back to "Attendance". Matches the spec.
- **Enter on Apply**: focused "Show records" via keyboard and pressed Enter after changing "From date" to
  `2026-11-20` — fired `GET .../attendance?from=2026-11-20&to=2026-12-02...`, confirming Enter submits the
  form the same as a click.
- **Enter on Download**: focused "Download CSV" via keyboard and pressed Enter — downloaded
  `wassel-transport-2026-11-20_2026-12-02.csv`, same as a click.

## 10. Role refusal — PASS

- Signed out of the admin account, signed in as `demo+head@wassel.local` (head of transportation): landed
  on `/head-of-transport`, their own home, as expected.
- Navigating directly to `/admin/attendance` as the head of transportation **redirected back to
  `/head-of-transport`** with no error shown — `RoleGuard`'s documented behaviour ("a user with another
  role goes to their own area"), not a 403 page. The admin screen is refused for this role.
- The head of transportation's own area (`/head-of-transport`) rendered normally afterward, with its own
  nav (Today, Live, Parents, Vehicles, Drivers, Students, Routes) — the head still reaches their own
  screens.

## 11. Console errors and failed network requests — PASS (none)

- Browser console: 0 errors, 0 warnings across the whole session (both the admin and the head-of-transport
  sign-ins), checked with `browser_console_messages` at `all: true`.
- Network: every request logged by the browser tool returned 2xx (200/204); no 4xx/5xx anywhere, including
  the role-refusal case (no admin-only request was even attempted there — `RoleGuard` redirected before
  any `/api/admin/...` call).

## Evidence files in this folder

- `report.md` (this file)
- `admin-attendance-360.png`
- `admin-attendance-768.png`
- `admin-attendance-1280.png`

None of these were staged in git, and no other files were touched. `application-local.yml`,
`docker-compose.yml` and `frontend/.env.local` were not opened or modified. The browser's own download/
screenshot scratch files landed in `.playwright-mcp/` (already git-ignored) and were left there, not
copied into this folder.

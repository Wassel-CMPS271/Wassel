# Admin transport overview contract (SCRUM-276)

One day of transport for the school's administrator: every route and direction with its state and counts, and the day's totals. Read-only. Build against this page, not against each other's code. One school.

Owner: Hashem (SCRUM-276). Moustafa owns the totals it reads ([transport-totals.md](transport-totals.md)) and the runs it lists ([runs.md](runs.md)). SCRUM-277 (admin attendance, export) is the neighbour and keeps the export.

## Conventions

- Cookie session, `credentials: "include"`. The endpoint is for the signed-in **administrator** only; the school comes from the session, never from the request.
- Dates are `"YYYY-MM-DD"`, the school's day in `Asia/Beirut` (the same days as the runs), never the browser's. Field names are camelCase.
- Errors are the usual `ProblemDetail` (see [Errors](#errors)).
- Samples are in [`samples/admin-transport-overview/`](samples/admin-transport-overview).

## Endpoint

| Method | Path | Admin | Head of transport | Driver | Parent | No session |
|---|---|---|---|---|---|---|
| GET | `/api/admin/transport-overview?date=` | 200 `TransportOverview` | 403 | 403 | 403 | 401 |

## Shapes

### TransportOverview

| Field | Type | Notes |
|---|---|---|
| `date` | date | the day answered (today when not given) |
| `dayType` | `SCHOOL_DAY` \| `HALF_DAY` \| `HOLIDAY` | as in runs.md |
| `studentsOnRoutes` | number | the roster **now** (active students on a route), whatever `date` asks for |
| `figures` | `Figures` | the totals row for `date`: `runs, runsFinished, pickedUp, droppedOff, notPresent, absent`, as in transport-totals.md |
| `runs` | `OverviewRun[]` | see [Rules](#rules) |

### OverviewRun

`route {id, name}`, `direction` (`MORNING` \| `AFTERNOON`), `state` (`NOT_STARTED` \| `IN_PROGRESS` \| `FINISHED`), `schoolTime` (`"HH:mm"` or null), `startedAt`, `endedAt` (moments or null), `vehicle {id, plateNumber, capacity}`, `driver {id, firstName, lastName}`, `counts {students, absent, pickedUp, droppedOff, notPresent}`.

They are the definitions of runs.md `RunSummary`, minus `id`, `date` and `locationSharing`. A row is identified by `route.id` and `direction`. "Still waiting" on a row is `students - absent - (MORNING ? pickedUp : droppedOff) - notPresent`, never below 0 (the head's progress rule in runs.md "Counts").

## Rules

- `date` is optional. Missing or empty (`?date=`) means today. A date after today, or before `2020-01-01` (the earliest day it answers for), is 400 on `date`; a value that is not `YYYY-MM-DD` is 400.
- **Read-only.** The call never creates a run.
  - **Today:** every route is listed with both directions. A direction with no run yet is `NOT_STARTED`, `startedAt` and `endedAt` null, counts `{students: the route's students, absent: live absences, pickedUp: 0, droppedOff: 0, notPresent: 0}`.
  - **A past day:** only the runs that were made are listed, exactly as the head's `GET /head-of-transport/runs?date=` lists them. A day nobody opened is `runs: []`.
- Order: routes in `GET /routes` order, morning before afternoon. A deleted route is not listed.
- `HOLIDAY` (calendar holiday, Saturday or Sunday): `runs: []`. `figures` is still the stored totals for the day, normally zeros; a screen should not show it.
- `figures` is `days[0]` of `GET /head-of-transport/transport-totals?from=<date>&to=<date>` for the same school, from the same service. Each student counts once a day there, so it is **not** the sum of the rows: a student on both runs counts once in `figures` and once per run in the rows.
- Rows carry no run id and no location sharing: the admin acts on no run. Driver: first and last name only. No student names, emails or phones.

## Errors

| Case | Status | Body |
|---|---|---|
| No session | 401 | empty |
| Signed in with another role | 403 | `detail` |
| `date` after today | 400 | `errors: { date: "The date must not be after today" }` |
| `date` before 2020-01-01 | 400 | `errors: { date: "The date must not be before 2020-01-01" }` |
| Any method but GET | 405 | `detail: "Method not allowed"`, header `Allow: GET` |
| A date that does not parse | 400 | `detail: "Invalid request parameter"` |

## Known limits

- The figures count stored rows: a route deleted during the day still counts in `figures` but is not listed, and a holiday added after runs existed shows `runs: []` while the stored figures are not zero.
- The rows and the figures are separate short reads, so a tap between them can show in one and not yet in the other until the next read.
- No range, no export (SCRUM-277) and no live update. `studentsOnRoutes` has no past value.

## Changing this contract

Change it by pull request to this file and the samples together, and tag Hashem, Moustafa and the owner of any screen that shows the overview.

// Tests for the students module (SCRUM-223), modeled on drivers.test.ts and
// client.test.ts. The calls are checked against the contract's paths,
// methods and bodies with fetch mocked, plus how backend errors surface.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addStudent,
  addStudentWithAddress,
  getStudents,
  IMPORT_BATCH_SIZE,
  importStudents,
  linkStudentParent,
  matchesFilters,
  searchStudents,
  setStudentLocation,
  updateStudentAddress,
  type ImportRow,
  type NewStudent,
  type Student,
} from "./students";
import { ApiValidationError } from "./errors";

const STUDENTS_URL = "http://localhost:8080/api/head-of-transport/students";

const STUDENT: Student = {
  id: "st-1",
  firstName: "Lina",
  lastName: "Daher",
  grade: "Grade 4",
  guardianName: "Rami Daher",
  guardianPhone: "+961 3 123 456",
  status: "active",
  address: "Hamra Street, Beirut",
  latitude: null,
  longitude: null,
  route: null,
  parentUserId: null,
  createdAt: "2026-01-01T00:00:00Z",
};

const NEW_STUDENT: NewStudent = {
  firstName: "Lina",
  lastName: "Daher",
  grade: "Grade 4",
  guardianName: "Rami Daher",
  guardianPhone: "+961 3 123 456",
};

function mockFetchOnce(ok: boolean, status: number, body?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: () => Promise.resolve(body),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function mockFetchSequence(responses: Array<{ ok: boolean; status: number; body?: unknown } | Error>) {
  const fetchMock = vi.fn();
  for (const response of responses) {
    if (response instanceof Error) {
      fetchMock.mockRejectedValueOnce(response);
    } else {
      const { ok, status, body } = response;
      fetchMock.mockResolvedValueOnce({ ok, status, json: () => Promise.resolve(body) });
    }
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("httpStudents", () => {
  it("lists students with a GET and no query string when there are no filters", async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await expect(getStudents()).resolves.toEqual([STUDENT]);
    expect(fetchMock).toHaveBeenCalledWith(STUDENTS_URL, expect.objectContaining({ method: "GET" }));
  });

  it("includes query, status, grade and route filters in the query string", async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await getStudents({ query: "lina", status: "active", grade: "Grade 4", route: "R1" });
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}?query=lina&status=active&grade=Grade+4&route=R1`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("sends the paused status filter as it is", async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await getStudents({ status: "paused" });
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}?status=paused`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it('omits status, grade and route from the query string when they are "all", and trims the query', async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await getStudents({ query: "  lina  ", status: "all", grade: "all", route: "all" });
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}?query=lina`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("sends no query string for a whitespace-only query and no other filters", async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await getStudents({ query: "   " });
    expect(fetchMock).toHaveBeenCalledWith(STUDENTS_URL, expect.objectContaining({ method: "GET" }));
  });

  it("searches students using the query filter", async () => {
    const fetchMock = mockFetchOnce(true, 200, [STUDENT]);

    await expect(searchStudents("lina")).resolves.toEqual([STUDENT]);
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}?query=lina`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("adds a student with a POST of the trimmed required fields, without an address when none is given", async () => {
    const fetchMock = mockFetchOnce(true, 201, STUDENT);
    const input: NewStudent = {
      firstName: " Lina ",
      lastName: " Daher ",
      grade: " Grade 4 ",
      guardianName: " Rami Daher ",
      guardianPhone: " +961 3 123 456 ",
    };

    await expect(addStudent(input)).resolves.toEqual(STUDENT);
    expect(fetchMock).toHaveBeenCalledWith(
      STUDENTS_URL,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          firstName: "Lina",
          lastName: "Daher",
          grade: "Grade 4",
          guardianName: "Rami Daher",
          guardianPhone: "+961 3 123 456",
        }),
      }),
    );
  });

  it("includes a trimmed address in the POST body when one is given", async () => {
    const fetchMock = mockFetchOnce(true, 201, STUDENT);

    await addStudent({ ...NEW_STUDENT, address: " Hamra Street, Beirut " });
    const sentBody = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(sentBody.address).toBe("Hamra Street, Beirut");
  });

  it("updates a student's address with a PATCH of the trimmed address, encoding the id", async () => {
    const fetchMock = mockFetchOnce(true, 200, { ...STUDENT, address: "Verdun, Beirut" });

    await expect(updateStudentAddress("a/b", " Verdun, Beirut ")).resolves.toEqual({
      ...STUDENT,
      address: "Verdun, Beirut",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}/a%2Fb/address`,
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ address: "Verdun, Beirut" }) }),
    );
  });

  it("sets a student's pickup location with a PATCH of latitude and longitude, encoding the id", async () => {
    const updated = { ...STUDENT, latitude: 33.9, longitude: 35.5 };
    const fetchMock = mockFetchOnce(true, 200, updated);

    await expect(setStudentLocation("a/b", 33.9, 35.5)).resolves.toEqual(updated);
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}/a%2Fb/location`,
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ latitude: 33.9, longitude: 35.5 }) }),
    );
  });

  it("links a parent to a student with a PATCH of parentUserId, encoding the id", async () => {
    const updated = { ...STUDENT, parentUserId: "p-1" };
    const fetchMock = mockFetchOnce(true, 200, updated);

    await expect(linkStudentParent("a/b", "p-1")).resolves.toEqual(updated);
    expect(fetchMock).toHaveBeenCalledWith(
      `${STUDENTS_URL}/a%2Fb/parent`,
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ parentUserId: "p-1" }) }),
    );
  });

  it("surfaces a duplicate student as an ApiValidationError keyed by guardianPhone", async () => {
    mockFetchOnce(false, 409, {
      errors: { guardianPhone: "A student named Lina Daher with guardian phone +961 3 123 456 already exists." },
    });

    try {
      await addStudent(NEW_STUDENT);
      expect.unreachable("expected addStudent to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiValidationError);
      expect((error as ApiValidationError).errors).toEqual({
        guardianPhone: "A student named Lina Daher with guardian phone +961 3 123 456 already exists.",
      });
    }
  });
});

describe("addStudentWithAddress", () => {
  it("returns addressSaved true, with a single request, when the create response already carries the trimmed address", async () => {
    const created = { ...STUDENT, address: "Hamra Street, Beirut" };
    const fetchMock = mockFetchSequence([{ ok: true, status: 201, body: created }]);

    await expect(addStudentWithAddress({ ...NEW_STUDENT, address: " Hamra Street, Beirut " })).resolves.toEqual({
      student: created,
      addressSaved: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to a PATCH when the create response's address doesn't match, returning addressSaved true on success", async () => {
    const created = { ...STUDENT, address: null };
    const updated = { ...STUDENT, address: "Hamra Street, Beirut" };
    const fetchMock = mockFetchSequence([
      { ok: true, status: 201, body: created },
      { ok: true, status: 200, body: updated },
    ]);

    await expect(addStudentWithAddress({ ...NEW_STUDENT, address: "Hamra Street, Beirut" })).resolves.toEqual({
      student: updated,
      addressSaved: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(`${STUDENTS_URL}/${created.id}/address`);
  });

  it("returns addressSaved false without throwing when both create and the PATCH fallback fail to persist the address", async () => {
    const created = { ...STUDENT, address: null };
    const fetchMock = mockFetchSequence([
      { ok: true, status: 201, body: created },
      new TypeError("Failed to fetch"),
    ]);

    await expect(addStudentWithAddress({ ...NEW_STUDENT, address: "Hamra Street, Beirut" })).resolves.toEqual({
      student: created,
      addressSaved: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("matchesFilters", () => {
  it("matches everything when there are no filters", () => {
    expect(matchesFilters(STUDENT)).toBe(true);
    expect(matchesFilters(STUDENT, {})).toBe(true);
  });

  it("filters by exact status, and ignores status when it is \"all\"", () => {
    expect(matchesFilters(STUDENT, { status: "active" })).toBe(true);
    expect(matchesFilters(STUDENT, { status: "inactive" })).toBe(false);
    expect(matchesFilters(STUDENT, { status: "paused" })).toBe(false);
    expect(matchesFilters(STUDENT, { status: "all" })).toBe(true);
  });

  it("tells a paused student apart from an active and an archived one", () => {
    const paused: Student = { ...STUDENT, status: "paused" };
    expect(matchesFilters(paused, { status: "paused" })).toBe(true);
    expect(matchesFilters(paused, { status: "active" })).toBe(false);
    expect(matchesFilters(paused, { status: "inactive" })).toBe(false);
    expect(matchesFilters(paused, { status: "all" })).toBe(true);
  });

  it("filters by exact grade, and ignores grade when it is \"all\"", () => {
    expect(matchesFilters(STUDENT, { grade: "Grade 4" })).toBe(true);
    expect(matchesFilters(STUDENT, { grade: "Grade 5" })).toBe(false);
    expect(matchesFilters(STUDENT, { grade: "all" })).toBe(true);
  });

  it("filters by exact route, and ignores route when it is \"all\"", () => {
    const onRoute = { ...STUDENT, route: "R1" };
    expect(matchesFilters(onRoute, { route: "R1" })).toBe(true);
    expect(matchesFilters(onRoute, { route: "R2" })).toBe(false);
    expect(matchesFilters(onRoute, { route: "all" })).toBe(true);
  });

  it("matches the query against first name, last name or guardian name, case-insensitively and trimmed", () => {
    expect(matchesFilters(STUDENT, { query: "  lina  " })).toBe(true);
    expect(matchesFilters(STUDENT, { query: "DAHER" })).toBe(true);
    expect(matchesFilters(STUDENT, { query: "rami" })).toBe(true);
    expect(matchesFilters(STUDENT, { query: "nonexistent" })).toBe(false);
  });

  it("excludes a student that fails any one of several filters", () => {
    expect(matchesFilters(STUDENT, { status: "active", grade: "Grade 5" })).toBe(false);
  });
});

// The bulk endpoint of docs/contracts/students-import.md (SCRUM-300), through the real request().
describe("importStudents", () => {
  const IMPORT_URL = `${STUDENTS_URL}/import`;
  const NOT_SAVED = "The server refused the import. Nothing was saved.";
  const MAYBE_SAVED = "These rows may or may not have been saved.";
  const stoppedAt = (row: number) => `The import stopped at row ${row}.`;

  function importRow(row: number, overrides: Partial<NewStudent> = {}): ImportRow {
    return { row, ...NEW_STUDENT, ...overrides };
  }

  function postedBodies(fetchMock: ReturnType<typeof vi.fn>) {
    return fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
  }

  // The server's answer for a batch where every row is refused, which is all a batching test needs.
  function allRejected(rows: ImportRow[]) {
    const results = rows.map(({ row }) => ({ row, status: "rejected", errors: { grade: "Grade is required" } }));
    return { ok: true, status: 200, body: { created: 0, rejected: rows.length, results } };
  }

  const hadi = importRow(5, { firstName: "Hadi", lastName: "Bou Saab", guardianPhone: "+961 70 333 222" });
  const hadiStudent: Student = { ...STUDENT, id: "st-2", firstName: "Hadi", lastName: "Bou Saab" };

  it("sends every row in one POST to the import endpoint, with its line number, and returns the server's answer as it is", async () => {
    const answer = {
      created: 1,
      rejected: 1,
      results: [
        { row: 2, status: "created", student: STUDENT },
        { row: 5, status: "rejected", errors: { guardianPhone: "Same student and guardian phone as row 2." } },
      ],
    };
    const fetchMock = mockFetchSequence([{ ok: true, status: 200, body: answer }]);

    await expect(importStudents([importRow(2), hadi])).resolves.toEqual({ result: answer, notSent: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(IMPORT_URL);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(postedBodies(fetchMock)[0]).toEqual({
      students: [
        { row: 2, ...NEW_STUDENT },
        { row: 5, firstName: "Hadi", lastName: "Bou Saab", grade: "Grade 4", guardianName: "Rami Daher", guardianPhone: "+961 70 333 222" },
      ],
    });
  });

  it("sends exactly the contract's six fields per row and nothing else", async () => {
    const fetchMock = mockFetchSequence([allRejected([importRow(3)])]);
    const withExtras = { ...importRow(3), address: "Hamra Street", status: "active" } as ImportRow;

    await importStudents([withExtras]);
    expect(Object.keys(postedBodies(fetchMock)[0].students[0]).sort()).toEqual(
      ["firstName", "grade", "guardianName", "guardianPhone", "lastName", "row"],
    );
  });

  it("keeps the server's field errors for a rejected row, every field name as sent", async () => {
    const errors = {
      guardianPhone: 'Use a format like "+961 3 123 456" or "+961 70 234 567"',
      firstName: "First name must be 100 characters or fewer",
    };
    mockFetchSequence([
      {
        ok: true,
        status: 200,
        body: {
          created: 1,
          rejected: 1,
          results: [
            { row: 2, status: "rejected", errors },
            { row: 5, status: "created", student: hadiStudent },
          ],
        },
      },
    ]);

    const { result, notSent } = await importStudents([importRow(2), hadi]);
    expect(Object.keys((result.results[0] as { errors: object }).errors)).toEqual(["guardianPhone", "firstName"]);
    expect(result).toMatchObject({ created: 1, rejected: 1 });
    expect(notSent).toEqual([]);
  });

  it("does not check duplicates itself: a repeat is sent and the server's answer is used", async () => {
    const fetchMock = mockFetchSequence([allRejected([importRow(2), importRow(9)])]);

    await importStudents([importRow(2), importRow(9)]);
    expect(postedBodies(fetchMock)[0].students.map((student: { row: number }) => student.row)).toEqual([2, 9]);
  });

  it("splits a long file into batches of 500, in order, and joins the answers", async () => {
    const rows = Array.from({ length: IMPORT_BATCH_SIZE * 2 + 1 }, (_, index) => importRow(index + 2));
    const fetchMock = mockFetchSequence([
      allRejected(rows.slice(0, 500)),
      allRejected(rows.slice(500, 1000)),
      allRejected(rows.slice(1000)),
    ]);

    const { result, notSent } = await importStudents(rows);
    expect(IMPORT_BATCH_SIZE).toBe(500);
    expect(postedBodies(fetchMock).map((body) => body.students.length)).toEqual([500, 500, 1]);
    expect(result.results.map((entry) => entry.row)).toEqual(rows.map((entry) => entry.row));
    expect(result).toMatchObject({ created: 0, rejected: 1001 });
    expect(notSent).toEqual([]);
  });

  it("puts the server's own text on every row of a 400 with errors.students, and saves nothing", async () => {
    const fetchMock = mockFetchSequence([
      {
        ok: false,
        status: 400,
        body: { detail: "Validation failed", errors: { students: "Row 5 appears more than once." } },
      },
    ]);

    await expect(importStudents([importRow(2), hadi])).resolves.toEqual({
      result: { created: 0, rejected: 0, results: [] },
      notSent: [
        { row: 2, message: "Row 5 appears more than once." },
        { row: 5, message: "Row 5 appears more than once." },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, { detail: "Malformed request body" }],
    [401, undefined],
    [403, { detail: "Access denied" }],
  ])("says nothing was saved for a %i", async (status, body) => {
    mockFetchSequence([{ ok: false, status, body }]);

    await expect(importStudents([importRow(2), hadi])).resolves.toEqual({
      result: { created: 0, rejected: 0, results: [] },
      notSent: [
        { row: 2, message: NOT_SAVED },
        { row: 5, message: NOT_SAVED },
      ],
    });
  });

  it.each([500, 503])("treats a %i as a lost answer: the rows may or may not have been saved", async (status) => {
    mockFetchSequence([{ ok: false, status, body: { detail: "An unexpected error occurred" } }]);

    const { result, notSent } = await importStudents([importRow(2), hadi]);
    expect(result.results).toEqual([]);
    expect(notSent).toEqual([
      { row: 2, message: `The import stopped here. ${MAYBE_SAVED}` },
      { row: 5, message: `The import stopped here. ${MAYBE_SAVED}` },
    ]);
  });

  it("treats a network failure like a lost answer", async () => {
    mockFetchSequence([new TypeError("Failed to fetch")]);

    const { notSent } = await importStudents([importRow(2)]);
    expect(notSent).toEqual([{ row: 2, message: `The import stopped here. ${MAYBE_SAVED}` }]);
  });

  it("stops at the first batch that fails: earlier answers stay, that batch is maybe saved, later rows are not sent", async () => {
    const rows = Array.from({ length: IMPORT_BATCH_SIZE * 2 + 2 }, (_, index) => importRow(index + 2));
    const fetchMock = mockFetchSequence([
      allRejected(rows.slice(0, 500)),
      { ok: false, status: 503, body: { detail: "An unexpected error occurred" } },
    ]);

    const { result, notSent } = await importStudents(rows);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.results).toHaveLength(500);
    const failedRow = rows[500].row;
    expect(notSent).toHaveLength(502);
    expect(notSent[0]).toEqual({ row: failedRow, message: `The import stopped here. ${MAYBE_SAVED}` });
    expect(notSent[499]).toEqual({ row: rows[999].row, message: `The import stopped here. ${MAYBE_SAVED}` });
    expect(notSent[500]).toEqual({ row: rows[1000].row, message: stoppedAt(failedRow) });
    expect(notSent[501]).toEqual({ row: rows[1001].row, message: stoppedAt(failedRow) });
  });

  it("returns an empty result for no rows, without calling the server", async () => {
    const fetchMock = mockFetchSequence([]);

    await expect(importStudents([])).resolves.toEqual({
      result: { created: 0, rejected: 0, results: [] },
      notSent: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

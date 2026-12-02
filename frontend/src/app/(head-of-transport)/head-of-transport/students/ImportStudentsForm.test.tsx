import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { importStudents, type ImportResult, type ImportRow } from "@/lib/api/students";
import { ImportStudentsForm } from "./ImportStudentsForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HEADER = "firstName,lastName,grade,guardianName,guardianPhone";
const IMPORT_URL = "http://localhost:8080/api/head-of-transport/students/import";

// The bulk endpoint, one POST for the whole file. An array has one answer per row sent, in order:
// "created" echoes the row back as a Student, { errors } is a rejected row. A { status, body } or an
// Error is the whole request failing (a refusal, or a network failure).
type RowAnswer = "created" | { errors: Record<string, string> };
type Failure = { status: number; body?: unknown } | Error;

function stubBackend(...steps: Array<RowAnswer[] | Failure>) {
  let calls = 0;
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const answer = steps[Math.min(calls++, steps.length - 1)];
    if (answer instanceof Error) throw answer;
    if (!Array.isArray(answer)) {
      return { ok: false, status: answer.status, json: async () => answer.body };
    }
    const { students } = JSON.parse(init.body as string) as { students: Array<{ row: number }> };
    const results = students.map(({ row, ...fields }, index) => {
      const rowAnswer = answer[index];
      if (rowAnswer === undefined) throw new Error("more rows than answers");
      if (rowAnswer === "created") {
        return {
          row, status: "created",
          student: {
            id: `st-${row}`, ...fields, status: "active", address: null, latitude: null, longitude: null,
            route: null, parentUserId: null, createdAt: "2026-11-20T09:30:00Z",
          },
        };
      }
      return { row, status: "rejected", errors: rowAnswer.errors };
    });
    const created = results.filter((result) => result.status === "created").length;
    return { ok: true, status: 200, json: async () => ({ created, rejected: results.length - created, results }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// Every row sent, over all the POSTs.
function postedRows(fetchMock: ReturnType<typeof stubBackend>) {
  return fetchMock.mock.calls.flatMap(([, init]) => JSON.parse(init.body as string).students);
}

// The real API call behind a spy, so the tests can check what the form passed.
function realImport() {
  return vi.fn<(rows: ImportRow[]) => Promise<ImportResult>>(importStudents);
}

function openForm() {
  fireEvent.click(screen.getByRole("button", { name: "Import CSV" }));
  return screen.getByRole("dialog");
}

function selectFile(dialog: HTMLElement, content: string, filename = "students.csv") {
  const file = new File([content], filename, { type: "text/csv" });
  const input = within(dialog).getByLabelText("CSV file") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

function previewLines(dialog: HTMLElement) {
  const [, ...bodyRows] = within(within(dialog).getByRole("table")).getAllByRole("row");
  return bodyRows.map((row) => within(row).getAllByRole("cell")[0].textContent);
}

function problemItems(dialog: HTMLElement) {
  const list = within(dialog).getByRole("list", { name: /Rows not imported/ });
  return within(list).getAllByRole("listitem").map((item) => item.textContent);
}

const VALID_CSV =
  `${HEADER}\n` +
  "Lina,Daher,Grade 4,Rami Daher,+961 3 123 456\n" +
  "Hadi,Bou Saab,Grade 5,Lina Bou Saab,+961 70 333 222\n";

const LINA: ImportRow = {
  row: 2, firstName: "Lina", lastName: "Daher", grade: "Grade 4", guardianName: "Rami Daher", guardianPhone: "+961 3 123 456",
};
const HADI: ImportRow = {
  row: 3, firstName: "Hadi", lastName: "Bou Saab", grade: "Grade 5", guardianName: "Lina Bou Saab", guardianPhone: "+961 70 333 222",
};

it("previews a valid file's rows and imports them, showing the result and letting the user close", async () => {
  const fetchMock = stubBackend(["created", "created"]);
  const onImport = realImport();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, VALID_CSV);

  expect(await within(dialog).findByText("Preview: students.csv")).toBeInTheDocument();
  expect(within(dialog).getByText("2 rows found — 2 valid, 0 invalid (skipped).")).toBeInTheDocument();
  expect(previewLines(dialog)).toEqual(["Row 2", "Row 3"]);

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  expect(onImport).toHaveBeenCalledWith([LINA, HADI]);

  expect(await within(dialog).findByText("Import complete")).toBeInTheDocument();
  expect(within(dialog).getByText("2 students added.")).toBeInTheDocument();
  expect(within(dialog).getByText("Created: 2 · Rejected: 0 · Skipped: 0")).toBeInTheDocument();
  expect(within(dialog).queryByRole("list")).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(IMPORT_URL);
  expect(postedRows(fetchMock).map((row) => row.row)).toEqual([2, 3]);

  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("lists a row the server rejected with its line, name, field label and the server's message", async () => {
  stubBackend([
    "created",
    { errors: { guardianPhone: "A student named Hadi Bou Saab with guardian phone +961 70 333 222 already exists." } },
  ]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(dialog, VALID_CSV);
  await within(dialog).findByText("Preview: students.csv");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(within(dialog).getByText("1 student added.")).toBeInTheDocument();
  expect(within(dialog).getByText("Created: 1 · Rejected: 1 · Skipped: 0")).toBeInTheDocument();
  expect(problemItems(dialog)).toEqual([
    "Row 3 · Hadi Bou Saab — Guardian phone: A student named Hadi Bou Saab with guardian phone +961 70 333 222 already exists.",
  ]);
});

it("shows a header error for an empty file, without calling onImport", async () => {
  const onImport = vi.fn();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, "");

  expect(await within(dialog).findByRole("alert")).toHaveTextContent("The file is empty.");
  expect(within(dialog).queryByText(/^Preview:/)).not.toBeInTheDocument();
  expect(onImport).not.toHaveBeenCalled();
});

it("shows a header error for a file missing a required column, without calling onImport", async () => {
  const onImport = vi.fn();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, "firstName,lastName,grade,guardianName\nLina,Daher,Grade 4,Rami Daher\n");

  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Missing required column: Guardian phone.");
  expect(onImport).not.toHaveBeenCalled();
});

it("flags a row with missing fields as invalid in the preview, without sending it", async () => {
  const fetchMock = stubBackend(["created"]);
  const onImport = realImport();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(
    dialog,
    `${HEADER}\n` +
      ",Daher,Grade 4,Rami Daher,+961 3 123 456\n" +
      "Hadi,Bou Saab,Grade 5,Lina Bou Saab,+961 70 333 222\n",
  );

  await within(dialog).findByText("Preview: students.csv");
  expect(within(dialog).getByText("2 rows found — 1 valid, 1 invalid (skipped).")).toBeInTheDocument();
  expect(within(dialog).getByText("Invalid: First name is required")).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 1 student" }));
  expect(onImport).toHaveBeenCalledWith([HADI]);
  await within(dialog).findByText("Import complete");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(problemItems(dialog)).toEqual(["Row 2 · Daher — First name: First name is required"]);
});

it("reads quoted cells with commas and escaped quotes, and sends them as one value", async () => {
  const fetchMock = stubBackend(["created"]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(dialog, `${HEADER}\n"Hadi","Bou Saab, Jr.",Grade 5,"Lina ""Lulu"" Bou Saab",+961 70 333 222\n`);

  await within(dialog).findByText("Preview: students.csv");
  expect(within(dialog).getByText("1 row found — 1 valid, 0 invalid (skipped).")).toBeInTheDocument();
  expect(within(dialog).getByText("Hadi Bou Saab, Jr.")).toBeInTheDocument();
  expect(within(dialog).getByText('Lina "Lulu" Bou Saab · +961 70 333 222')).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 1 student" }));
  await within(dialog).findByText("Import complete");
  expect(postedRows(fetchMock)).toEqual([
    { row: 2, firstName: "Hadi", lastName: "Bou Saab, Jr.", grade: "Grade 5", guardianName: 'Lina "Lulu" Bou Saab', guardianPhone: "+961 70 333 222" },
  ]);
});

it("numbers a row after a blank line by its line in the file", async () => {
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(dialog, `${HEADER}\n\nLina,Daher,Grade 4,Rami Daher,+961 3 123 456\n`);

  await within(dialog).findByText("Preview: students.csv");
  expect(previewLines(dialog)).toEqual(["Row 3"]);
});

it("blocks a file with more than 500 rows to send, without calling onImport, and lets the user pick another file", async () => {
  const onImport = vi.fn();
  render(<ImportStudentsForm onImport={onImport} />);
  const tooMany = Array.from({ length: 501 }, (_, i) => `Student${i},Daher,Grade 4,Rami Daher,+961 3 123 456`);

  const dialog = openForm();
  selectFile(dialog, [HEADER, ...tooMany].join("\n"));

  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "This file has 501 students to import. Import at most 500 at a time.",
  );
  expect(within(dialog).queryByText(/^Preview:/)).not.toBeInTheDocument();
  expect(onImport).not.toHaveBeenCalled();

  selectFile(dialog, VALID_CSV, "smaller.csv");
  expect(await within(dialog).findByText("Preview: smaller.csv")).toBeInTheDocument();
  expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
});

it("clears the file input after an error, so picking the same file again (e.g. once it's fixed) is read", async () => {
  const onImport = vi.fn();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  const input = within(dialog).getByLabelText("CSV file") as HTMLInputElement;
  // A browser input only fires "change" again for the same path if its value
  // was reset after the first pick; jsdom can't model that, so this checks
  // directly that the input's value is cleared on the error path.
  const valueSetter = vi.spyOn(input, "value", "set");

  const tooMany = Array.from({ length: 501 }, (_, i) => `Student${i},Daher,Grade 4,Rami Daher,+961 3 123 456`);
  selectFile(dialog, [HEADER, ...tooMany].join("\n"), "big.csv");
  await within(dialog).findByRole("alert");
  expect(valueSetter).toHaveBeenCalledWith("");

  // The user fixes the file (same name, now under the limit) and picks it again.
  selectFile(dialog, VALID_CSV, "big.csv");
  expect(await within(dialog).findByText("Preview: big.csv")).toBeInTheDocument();
});

it("shows one list sorted by line that mixes skipped and rejected rows", async () => {
  const fetchMock = stubBackend([
    "created",
    { errors: { guardianPhone: 'Use a format like "+961 3 123 456" or "+961 70 234 567"' } },
    "created",
    "created",
  ]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(
    dialog,
    [
      HEADER,
      "Lina,Daher,Grade 4,Rami Daher,+961 3 123 456",
      "Rami,Aziz,Grade 2,Samir Aziz,03 444 333",
      "Nour,Haddad,,Karim Haddad,+961 3 555 666",
      "Hadi,Bou Saab,Grade 5,Lina Bou Saab,+961 70 333 222",
      "Zeina,Fakhoury,Grade 3,Nabil Fakhoury,+961 3 222 111",
    ].join("\n"),
  );
  await within(dialog).findByText("Preview: students.csv");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 4 students" }));

  await within(dialog).findByText("Import complete");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByText("Created: 3 · Rejected: 1 · Skipped: 1")).toBeInTheDocument();
  expect(problemItems(dialog)).toEqual([
    'Row 3 · Rami Aziz — Guardian phone: Use a format like "+961 3 123 456" or "+961 70 234 567"',
    "Row 4 · Nour Haddad — Grade: Grade is required",
  ]);
  expect(within(dialog).queryByText(/The import stopped/)).not.toBeInTheDocument();
});

const ALREADY_EXISTS = {
  guardianPhone: "A student named Lina Daher with guardian phone +961 3 123 456 already exists.",
};

async function openPreview(dialog: HTMLElement, content = VALID_CSV) {
  selectFile(dialog, content);
  await within(dialog).findByText("Preview: students.csv");
}

it("shows a 400's errors.students and leaves the preview as it was, with nothing imported", async () => {
  const fetchMock = stubBackend({ status: 400, body: { detail: "Validation failed", errors: { students: "Row 3 appears more than once." } } });
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Row 3 appears more than once.");
  expect(within(dialog).getByText("Preview: students.csv")).toBeInTheDocument();
  expect(within(dialog).queryByText("Import complete")).not.toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Import 2 students" })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  [401, undefined],
  [403, { detail: "Access denied" }],
  [500, { detail: "An unexpected error occurred" }],
])("says something went wrong for a %i and stays on the preview", async (status, body) => {
  stubBackend({ status, body });
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
  expect(within(dialog).getByText("Preview: students.csv")).toBeInTheDocument();
  expect(within(dialog).queryByText("Import complete")).not.toBeInTheDocument();
});

it("after a network failure, says on the retry's results that rows marked 'already exists' may come from the failed attempt", async () => {
  const fetchMock = stubBackend(new TypeError("Failed to fetch"), ["created", { errors: ALREADY_EXISTS }]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
  expect(within(dialog).queryByText(/earlier attempt/)).not.toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByText("Import complete");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(within(dialog).getByText(/An earlier attempt of this file got no answer\. Rows marked "already exists" may have been added by that attempt\./)).toBeInTheDocument();
});

it("shows no retry note after a network failure when no row is marked 'already exists'", async () => {
  stubBackend(new TypeError("Failed to fetch"), ["created", "created"]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByRole("alert");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(within(dialog).queryByText(/earlier attempt/)).not.toBeInTheDocument();
});

it("shows no retry note after a failure that had an answer, even if a row is marked 'already exists'", async () => {
  stubBackend({ status: 500, body: { detail: "An unexpected error occurred" } }, ["created", { errors: ALREADY_EXISTS }]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByRole("alert");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(within(dialog).queryByText(/earlier attempt/)).not.toBeInTheDocument();
});

it("forgets an earlier failed attempt when another file is picked", async () => {
  stubBackend(new TypeError("Failed to fetch"), ["created", { errors: ALREADY_EXISTS }]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByRole("alert");

  fireEvent.click(within(dialog).getByRole("button", { name: /Choose a different file/ }));
  await openPreview(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(within(dialog).queryByText(/earlier attempt/)).not.toBeInTheDocument();
});

it("does not show the stopped note when every row got an answer", async () => {
  stubBackend(["created", { errors: { guardianPhone: "Taken" } }]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(dialog, VALID_CSV);
  await within(dialog).findByText("Preview: students.csv");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(within(dialog).queryByText(/The import stopped/)).not.toBeInTheDocument();
});

it("numbers rows by file line through a BOM, CRLF, blank lines and a quoted newline, in the preview and the results", async () => {
  stubBackend([
    { errors: { guardianPhone: "A student named Lina Daher with guardian phone +961 3 123 456 already exists." } },
    { errors: { guardianPhone: 'Use a format like "+961 3 123 456" or "+961 70 234 567"' } },
  ]);
  render(<ImportStudentsForm onImport={realImport()} />);

  // Line 1 blank, the header on line 2, Lina on lines 3-4, line 5 blank, Hadi on line 6.
  const dialog = openForm();
  selectFile(
    dialog,
    `﻿\r\n${HEADER}\r\nLina,Daher,"Grade\r\n4",Rami Daher,+961 3 123 456\r\n\r\nHadi,Bou Saab,Grade 5,Lina Bou Saab,03 444 333\r\n`,
  );

  await within(dialog).findByText("Preview: students.csv");
  expect(previewLines(dialog)).toEqual(["Row 3", "Row 6"]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));

  await within(dialog).findByText("Import complete");
  expect(problemItems(dialog)).toEqual([
    "Row 3 · Lina Daher — Guardian phone: A student named Lina Daher with guardian phone +961 3 123 456 already exists.",
    'Row 6 · Hadi Bou Saab — Guardian phone: Use a format like "+961 3 123 456" or "+961 70 234 567"',
  ]);
});

it("sends nothing for a file whose rows are all skipped, and says there is nothing to import", async () => {
  const fetchMock = stubBackend([]);
  const onImport = realImport();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, `${HEADER}\n,Daher,Grade 4,Rami Daher,+961 3 123 456\nHadi,,Grade 5,Lina Bou Saab,+961 70 333 222\n`);

  await within(dialog).findByText("Preview: students.csv");
  expect(within(dialog).getByText("2 rows found — 0 valid, 2 invalid (skipped).")).toBeInTheDocument();
  const button = within(dialog).getByRole("button", { name: "No valid rows to import" });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(onImport).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("keeps the dialog open on Escape while an import is running", async () => {
  let finish: (outcome: ImportResult) => void = () => {};
  const onImport = vi.fn(() => new Promise<ImportResult>((resolve) => { finish = resolve; }));
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, VALID_CSV);
  await within(dialog).findByText("Preview: students.csv");
  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByRole("button", { name: "Importing..." });

  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  finish({ created: 0, rejected: 0, results: [] });
  expect(await within(dialog).findByText("Import complete")).toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("announces the outcome through a status region that is already in the dialog before the import", async () => {
  stubBackend(["created", { errors: { guardianPhone: "Taken" } }]);
  render(<ImportStudentsForm onImport={realImport()} />);

  const dialog = openForm();
  selectFile(dialog, VALID_CSV);
  await within(dialog).findByText("Preview: students.csv");
  const status = within(dialog).getByRole("status");
  expect(status).toHaveTextContent("");

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 2 students" }));
  await within(dialog).findByText("Import complete");
  expect(within(dialog).getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("1 student added. 1 row not imported.");
});

it("reads the contract's sample file into request.json's six rows and shows response-partial.json's problems", async () => {
  // docs/contracts/samples/students-import/request.json: header on line 1, a blank line 4.
  const csv = [
    HEADER,
    "Zeina,Fakhoury,Grade 3,Nabil Fakhoury,+961 3 222 111",
    "Hadi,Bou Saab, Grade 5 ,Lina Bou Saab,+961 70 333 222",
    "",
    "Rami,Aziz,Grade 2,Samir Aziz,03 444 333",
    "zeina,FAKHOURY,Grade 3,Nabil Fakhoury,+961 3 222 111",
    "Tarek,Mansour,4,Maya Mansour,+961 3 411 001",
    ",Khoury,  ,Joseph Khoury,+961 71 555 444",
  ].join("\n");
  // response-partial.json's answers for rows 2, 3, 5, 6 and 7: the server judges the repeat (row 6) itself.
  const fetchMock = stubBackend([
    "created",
    "created",
    { errors: { guardianPhone: 'Use a format like "+961 3 123 456" or "+961 70 234 567"' } },
    { errors: { guardianPhone: "Same student and guardian phone as row 2." } },
    { errors: { guardianPhone: "A student named Tarek Mansour with guardian phone +961 3 411 001 already exists." } },
  ]);
  const onImport = realImport();
  render(<ImportStudentsForm onImport={onImport} />);

  const dialog = openForm();
  selectFile(dialog, csv);

  await within(dialog).findByText("Preview: students.csv");
  expect(previewLines(dialog)).toEqual(["Row 2", "Row 3", "Row 5", "Row 6", "Row 7", "Row 8"]);
  expect(within(dialog).getByText("6 rows found — 5 valid, 1 invalid (skipped).")).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "Import 5 students" }));
  expect(onImport.mock.calls[0][0].map((row) => row.row)).toEqual([2, 3, 5, 6, 7]);

  await within(dialog).findByText("Import complete");
  expect(postedRows(fetchMock).map((row) => row.firstName)).toEqual(["Zeina", "Hadi", "Rami", "zeina", "Tarek"]);
  expect(within(dialog).getByText("2 students added.")).toBeInTheDocument();
  expect(within(dialog).getByText("Created: 2 · Rejected: 3 · Skipped: 1")).toBeInTheDocument();
  expect(problemItems(dialog)).toEqual([
    'Row 5 · Rami Aziz — Guardian phone: Use a format like "+961 3 123 456" or "+961 70 234 567"',
    "Row 6 · zeina FAKHOURY — Guardian phone: Same student and guardian phone as row 2.",
    "Row 7 · Tarek Mansour — Guardian phone: A student named Tarek Mansour with guardian phone +961 3 411 001 already exists.",
    "Row 8 · Khoury — First name: First name is required; Grade: Grade is required",
  ]);
});

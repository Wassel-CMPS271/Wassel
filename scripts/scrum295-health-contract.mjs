import assert from "node:assert/strict";

// SCRUM-290/285: public status without component details. Spring may list the
// two public group names; neither a group payload nor deployment data is allowed.
export function verifyPublicHealth(body) {
  assert.ok(body && typeof body === "object" && !Array.isArray(body), "Health must be a JSON object");
  assert.ok(["UP", "DOWN"].includes(body.status), "Health must report UP or DOWN");
  for (const key of Object.keys(body)) {
    assert.ok(["status", "groups"].includes(key), "Health contains an unexpected public field");
  }
  if (Object.hasOwn(body, "groups")) {
    assert.ok(Array.isArray(body.groups) && body.groups.length > 0 && body.groups.length <= 2,
      "Health groups must be a bounded list of public names");
    assert.equal(new Set(body.groups).size, body.groups.length, "Health group names must be unique");
    assert.ok(body.groups.every(group => ["liveness", "readiness"].includes(group)),
      "Health must not disclose component or deployment group names");
  }
  return { status: body.status, keys: Object.keys(body).sort() };
}

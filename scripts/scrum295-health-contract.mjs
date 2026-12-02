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

// PR212 adds only HEAD on the existing public health path. A successful
// status alone must not hide a redirect, auth refusal or unexpected body.
export async function verifyPublicHealthHead(response) {
  assert.equal(response.status, 200, "Public HEAD health must answer200");
  assert.equal(await response.text(), "", "HEAD health must not return a body");
  return { httpStatus: response.status, emptyBody: true };
}

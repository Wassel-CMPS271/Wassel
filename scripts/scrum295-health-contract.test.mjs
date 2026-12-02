import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyPublicHealth, verifyPublicHealthHead } from "./scrum295-health-contract.mjs";

test("accepts the minimal approved public status", () => {
  assert.deepEqual(verifyPublicHealth({status:"UP"}), {status:"UP",keys:["status"]});
});
test("accepts observed Spring group names without inventing an exact status-only contract", () => {
  assert.deepEqual(verifyPublicHealth({groups:["liveness","readiness"],status:"UP"}),
    {status:"UP",keys:["groups","status"]});
});
test("DOWN remains DOWN rather than being converted into a healthy pass", () => {
  assert.equal(verifyPublicHealth({status:"DOWN"}).status,"DOWN");
});

test("a HEAD200 cannot conceal an unexpected response body", async () => {
  await assert.rejects(verifyPublicHealthHead(new Response("private details", { status: 200 })), /must not return a body/);
});
for (const field of ["components","details","database","password","version","_links"]) {
  test("rejects public " + field + " even if status is UP", () => {
    assert.throws(() => verifyPublicHealth({status:"UP",[field]:{secret:"do not publish"}}), /unexpected public field/);
  });
}
test("rejects nested component details hidden in groups", () => {
  assert.throws(() => verifyPublicHealth({status:"UP",groups:[{readiness:{db:"private"}}]}), /disclose/);
});
test("rejects unknown and duplicate group names", () => {
  for (const groups of [["database"],["readiness","readiness"],[],"readiness"]) {
    assert.throws(() => verifyPublicHealth({status:"UP",groups}));
  }
});
test("rejects malformed and unknown health statuses", () => {
  for(const body of [null,[],"UP",{}, {status:"UNKNOWN"}]) assert.throws(()=>verifyPublicHealth(body));
});

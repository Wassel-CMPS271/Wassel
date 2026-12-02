/**
 * SCRUM-295: black-box self-tests for the independent metrics access verifier.
 * Uses an in-process loopback HTTP fixture; no real account or production API.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { METRIC_FIELDS } from "./scrum295-metrics-contract.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const verifier = join(here, "scrum295-verify-metrics.mjs");
const metrics = {
  http5xx: 0, p95Latency: 25.5, http429: 1, failedSignIns: 1,
  lockouts: 0, notificationsSent: 2, notificationsFailed: 0,
};
const fields = Object.fromEntries(Object.keys(metrics).map((key) => [key, key]));
const auth = {
  admin: "test_role=admin",
  head: "test_role=head",
  driver: "test_role=driver",
  parent: "test_role=parent",
};

async function fixture(options = {}) {
  const server = createServer((request, response) => {
    const cookie = request.headers.cookie || "";
    const role = cookie.split("; ").find((x) => x.startsWith("test_role="))?.split("=")[1];
    let code = 404;
    let data = null;
    if (request.method === "GET" && request.url === "/actuator/health") {
      code = 200; data = options.health ?? { status: "UP" };
    } else if (request.method === "HEAD" && request.url === "/actuator/health") {
      code = options.headStatus ?? 200;
    } else if (["POST", "OPTIONS"].includes(request.method) && request.url === "/actuator/health") {
      code = options.openHealthMethod === request.method ? 204 : 401;
    } else if (["GET", "HEAD"].includes(request.method) && request.url === "/actuator") {
      code = role ? 200 : 401;
      if (role) data = { _links: {
        self: { href: "http://fixture/actuator" }, health: { href: "http://fixture/actuator/health" },
        ...(options.discoveryExtra ? { env: { href: "http://fixture/actuator/env" } } : {}),
      } };
    } else if (request.method === "HEAD" && ["/actuator/env", "/actuator/info", "/actuator/health/db"].includes(request.url)) {
      code = options.openHeadPath === request.url ? 200 : role ? 404 : 401;
    } else if (request.method === "GET" && request.url === "/actuator/env") {
      code = role ? 404 : 401;
    } else if (request.method === "GET" && (request.url === "/api/admin/test-metrics" || request.url === "/api/admin/metrics")) {
      code = !role ? 401 : role === "admin" ? 200
        : (role === options.unauthorizedAllowedRole ? 200 : 403);
      if (code === 200) data = options.payload ?? (options.omitCounter
        ? Object.fromEntries(Object.entries(metrics).filter(([key]) => key !== options.omitCounter))
        : metrics);
    }
    response.writeHead(code, { "content-type": "application/json" });
    response.end(JSON.stringify(data ?? { status: code }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  return { server, origin: "http://127.0.0.1:" + addr.port };
}

async function runVerifier(origin, envExtra = {}) {
  const env = {
    ...process.env,
    SCRUM295_BASE_URL: origin,
    SCRUM295_METRICS_PATH: "/api/admin/test-metrics",
    SCRUM295_ADMIN_COOKIE: auth.admin,
    SCRUM295_HEAD_COOKIE: auth.head,
    SCRUM295_DRIVER_COOKIE: auth.driver,
    SCRUM295_PARENT_COOKIE: auth.parent,
    SCRUM295_FIELDS: JSON.stringify(fields),
    ...envExtra,
  };
  // Node's test runner injects NODE_TEST_CONTEXT; propagating it makes a nested
  // --test subprocess silently skip tests and return 0, masking negative controls.
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, ["--test", verifier], {
    env, stdio: ["ignore", "pipe", "pipe"],
  });
  const chunks = [];
  child.stdout.on("data", (x) => chunks.push(x));
  child.stderr.on("data", (x) => chunks.push(x));
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  return { code, output: Buffer.concat(chunks).toString("utf8") };
}

async function againstFixture(options, check) {
  const { server, origin } = await fixture(options);
  try { return await check(origin); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test("passes the healthy endpoint with all role restrictions and metrics", async () => {
  await againstFixture({}, async (origin) => {
    const result = await runVerifier(origin);
    assert.equal(result.code, 0, result.output);
  });
});

test("accepts real grouped health while retaining all ten access checks", async () => {
  await againstFixture({health:{status:"UP",groups:["liveness","readiness"]}}, async origin => {
    const result=await runVerifier(origin);
    assert.equal(result.code,0,result.output); assert.match(result.output,/tests 10/);
  });
});
test("a leaking health payload fails the real HTTP verifier", async () => {
  await againstFixture({health:{status:"UP",components:{db:{status:"UP"}}}}, async origin => {
    const result=await runVerifier(origin);
    assert.notEqual(result.code,0); assert.match(result.output,/unexpected public field/);
  });
});
test("HTTP200 with DOWN does not pass health acceptance", async () => {
  await againstFixture({health:{status:"DOWN"}}, async origin => {
    const result=await runVerifier(origin); assert.notEqual(result.code,0);
  });
});

test("fails if a non-admin role can access the admin metrics endpoint", async () => {
  await againstFixture({ unauthorizedAllowedRole: "parent" }, async (origin) => {
    const result = await runVerifier(origin);
    assert.notEqual(result.code, 0);
    assert.match(result.output, /admin metrics reject parent/);
  });
});

test("fails if a required metric is absent", async () => {
  await againstFixture({ omitCounter: "http429" }, async (origin) => {
    const result = await runVerifier(origin);
    assert.notEqual(result.code, 0);
    assert.match(result.output, /http429 must be numeric/);
  });
});

test("fails closed on missing admin API path", async () => {
  await againstFixture({}, async (origin) => {
    const result = await runVerifier(origin, { SCRUM295_METRICS_PATH: "/actuator/env" });
    assert.notEqual(result.code, 0);
    assert.match(result.output, /relative \/api\/admin/);
  });
});


const canonical = () => ({
  since: "2026-11-23T06:00:00Z", resetsOnRestart: true,
  requests: { total: 10, serverErrors: 1, errorRate: 0.1, tooManyRequests: 1, p95Millis: 25, latencySample: 10 },
  signIns: { failed: 2, lockouts: 1 }, notifications: { sent: 3, failed: 1, successRate: 0.75 },
});
const canonicalEnv = { SCRUM295_METRICS_PATH: "/api/admin/metrics", SCRUM295_FIELDS: JSON.stringify(METRIC_FIELDS) };

test("canonical endpoint performs all ten smoke checks using the actual nested contract", async () => {
  await againstFixture({ payload: canonical() }, async origin => {
    const result = await runVerifier(origin, canonicalEnv);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /tests 10/);
  });
});
test("canonical cold-start null p95 is not replaced with a fabricated zero", async () => {
  const payload = canonical();
  payload.requests = { total: 0, serverErrors: 0, errorRate: null, tooManyRequests: 0, p95Millis: null, latencySample: 0 };
  payload.signIns = { failed: 0, lockouts: 0 }; payload.notifications = { sent: 0, failed: 0, successRate: null };
  await againstFixture({ payload }, async origin => {
    const result = await runVerifier(origin, canonicalEnv);
    assert.equal(result.code, 0, result.output); assert.match(result.output, /tests 10/);
  });
});
test("canonical endpoint must disclose restart semantics", async () => {
  const payload = canonical(); payload.resetsOnRestart = false;
  await againstFixture({ payload }, async origin => {
    const result = await runVerifier(origin, canonicalEnv);
    assert.notEqual(result.code, 0); assert.match(result.output, /resetsOnRestart/);
  });
});
test("canonical endpoint rejects a fabricated success ratio", async () => {
  const payload = canonical(); payload.notifications.successRate = 1;
  await againstFixture({ payload }, async origin => {
    const result = await runVerifier(origin, canonicalEnv);
    assert.notEqual(result.code, 0); assert.match(result.output, /disagrees with its counters/);
  });
});

test("rejects the original HEAD401 defect despite a healthy GET", async () => {
  await againstFixture({ headStatus: 401 }, async origin => {
    const result = await runVerifier(origin);
    assert.notEqual(result.code, 0); assert.match(result.output, /Public HEAD health must answer200/);
  });
});

test("does not accept a redirected HEAD as the actual health endpoint", async () => {
  await againstFixture({ headStatus: 302 }, async origin => {
    const result = await runVerifier(origin); assert.notEqual(result.code, 0);
  });
});

test("rejects HEAD exposure of a non-health actuator target", async () => {
  await againstFixture({ openHeadPath: "/actuator/health/db" }, async origin => {
    const result = await runVerifier(origin); assert.notEqual(result.code, 0);
    assert.match(result.output, /HEAD does not open other actuator targets/);
  });
});

test("rejects an opened OPTIONS method on public health", async () => {
  await againstFixture({ openHealthMethod: "OPTIONS" }, async origin => {
    const result = await runVerifier(origin); assert.notEqual(result.code, 0);
    assert.match(result.output, /public health still rejects POST and OPTIONS/);
  });
});

test("authenticated discovery cannot advertise another actuator endpoint", async () => {
  await againstFixture({ discoveryExtra: true }, async origin => {
    const result = await runVerifier(origin); assert.notEqual(result.code, 0);
    assert.match(result.output, /Discovery advertises a non-health endpoint/);
  });
});

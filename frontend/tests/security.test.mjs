import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const testDirectory = dirname(fileURLToPath(import.meta.url));

function loadUtility(name, globals = {}) {
  const source = readFileSync(join(testDirectory, "../src/app/utils", name + ".ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, ...globals });
  return exports;
}

test("untrusted itinerary and form text cannot become HTML markup", () => {
  const { escapeHtml } = loadUtility("escapeHtml");
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(escapeHtml("' & <script>"), "&#39; &amp; &lt;script&gt;");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml("Tokyo 1200"), "Tokyo 1200");
});

test("guest credentials are scoped to session and survive tab refresh", () => {
  const storage = new Map();
  const sessionStorage = { setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) };
  const access = loadUtility("sessionAccess", { sessionStorage });
  access.rememberGuest("first", "secret");
  assert.equal(access.guestHeaders("first")["X-Guest-Token"], "secret");
  assert.equal(Object.keys(access.guestHeaders("other")).length, 0);
  const refreshed = loadUtility("sessionAccess", { sessionStorage });
  assert.equal(refreshed.guestHeaders("first")["X-Guest-Token"], "secret");
});

test("storage denial still permits guest requests within the current page", () => {
  const access = loadUtility("sessionAccess", { sessionStorage: {
    setItem() { throw new Error("denied"); }, getItem() { throw new Error("denied"); },
  } });
  access.rememberGuest("first", "secret");
  assert.equal(access.guestHeaders("first")["X-Guest-Token"], "secret");
});

function planner(fetch, timers = {}) {
  const access = loadUtility("sessionAccess");
  access.rememberGuest("trip", "secret");
  return loadUtility("plannerApi", {
    require: () => access,
    process: { env: {} },
    AbortSignal, fetch, setTimeout, clearTimeout, ...timers,
  });
}

const job = { action: "generate", taskId: "job", sessionId: "trip" };

test("watch backs off and respects Retry-After without repeating a POST", async () => {
  const waits = [];
  const replies = [
    Response.json({}, { status: 429, headers: { "Retry-After": "10" } }),
    Response.json({ status: "retrying" }),
    Response.json({ status: "completed", result: { itinerary: "Kyoto" } }),
  ];
  const requests = [];
  const api = planner(async (url, options) => {
    requests.push({ url, ...options });
    return replies.shift();
  }, { setTimeout(fn, ms) { waits.push(ms); queueMicrotask(fn); } });
  const result = await api.watch(job, new AbortController().signal, () => {});
  assert.equal(result.itinerary, "Kyoto");
  assert.deepEqual(waits, [10000, 3000]);
  assert.equal(requests.length, 3);
  for (const req of requests) {
    assert.equal(req.method, "GET");
    assert.equal(req.headers["X-Guest-Token"], "secret");
    assert.ok(req.url.endsWith("/api/tasks/job/"));
  }
});

test("access errors, failed tasks and invalid results stop immediately", async () => {
  for (const response of [
    Response.json({}, { status: 403 }),
    Response.json({ status: "failed", error: "Try again" }),
    Response.json({ status: "completed", result: null }),
  ]) {
    let calls = 0;
    const api = planner(async () => { calls++; return response; });
    await assert.rejects(api.watch(job, new AbortController().signal, () => {}),
      error => error instanceof api.PlannerError && !error.transient);
    assert.equal(calls, 1);
  }
});

test("pausing cancels the scheduled check and an expired watch is resumable", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  const api = planner(async () => { calls++; return Response.json({ status: "running" }); });
  await assert.rejects(api.watch(job, ctrl.signal, () => queueMicrotask(() => ctrl.abort())),
    { name: "AbortError" });
  await assert.rejects(api.watch(job, new AbortController().signal, () => {}, undefined, 0),
    error => error.transient === true);
  assert.equal(calls, 1);
});

test("bearer authorization takes precedence over guest credentials", async () => {
  let headers;
  const api = planner(async (_, options) => {
    headers = options.headers;
    return Response.json({ session_id: "trip", task_id: "job" });
  });
  await api.submit("refine", { feedback: "add lunch" }, {
    sessionId: "trip", accessToken: "user-token", signal: new AbortController().signal,
  });
  assert.equal(headers.Authorization, "Bearer user-token");
  assert.equal(headers["X-Guest-Token"], undefined);
});

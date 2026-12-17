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

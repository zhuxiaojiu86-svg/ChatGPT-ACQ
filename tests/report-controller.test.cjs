"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const REPORT_SRC = fs.readFileSync(path.join(ROOT, "scripts/chatgpt-report.js"), "utf8");
const REPORT_URL = "https://chatgpt.com/chatgpt-acq-report";
const OBS_KEY = "chatgpt.acq.observations.v1";
const CFG_KEY = "chatgpt.acq.config.v1";

function createMemoryStore(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    read(key) {
      return map.has(key) ? map.get(key) : null;
    },
    write(value, key) {
      map.set(key, String(value));
      return true;
    }
  };
}

function runReport({ url = REPORT_URL, method = "GET", headers = {}, body, store }) {
  const mem = store || createMemoryStore();
  let doneArg;
  const sandbox = {
    $request: { url, method, headers, body },
    $persistentStore: mem,
    $done(arg) {
      doneArg = arg;
    },
    console: { log() {} }
  };
  vm.runInNewContext(REPORT_SRC, sandbox, { filename: "scripts/chatgpt-report.js" });
  return { res: doneArg && doneArg.response, raw: doneArg, store: mem };
}

function postForm(store, fields, extraHeaders) {
  const encoded = Object.entries(fields)
    .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
    .join("&");
  return runReport({
    url: REPORT_URL,
    method: "POST",
    headers: Object.assign({
      Origin: "https://chatgpt.com",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8"
    }, extraHeaders || {}),
    body: encoded,
    store
  });
}

function getJson(store) {
  const { res } = runReport({ url: REPORT_URL + "?format=json", store });
  assert.equal(res.status, 200);
  assert.equal(res.headers["Content-Type"], "application/json; charset=utf-8");
  assert.equal(res.headers["Content-Disposition"], 'attachment; filename="chatgpt-acq-report.json"');
  return JSON.parse(res.body);
}

test("GET HTML renders zero-JS hardened report and escapes untrusted payloads", () => {
  const store = createMemoryStore({
    [OBS_KEY]: JSON.stringify({
      schemaVersion: 1,
      version: "chatgpt-acq-v0.2.0",
      updatedAt: "2026-11-26T12:00:00.000Z",
      scannedResponses: 3,
      matchedResponses: 1,
      items: [{
        source: "json",
        productId: 'com.openai.<script>alert(1)</script>',
        plan: 'plus" onclick="evil()',
        price: "$19.99",
        currency: "USD",
        period: "monthly",
        storefront: "US",
        count: 2,
        firstSeen: "2026-11-26T11:00:00.000Z",
        lastSeen: "2026-11-26T12:00:00.000Z"
      }],
      recentResponses: [{
        at: "2026-11-26T12:00:00.000Z",
        host: "chatgpt.com",
        route: "/backend-api/subscriptions",
        bodyType: "text",
        parseMode: "json",
        status: "new-items",
        candidateCount: 1,
        addedCount: 1,
        omittedCount: 0,
        ignoredCount: 0
      }]
    })
  });

  const { res } = runReport({ store });
  assert.equal(res.status, 200);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.equal(res.headers["X-Frame-Options"], "DENY");
  assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
  assert.match(res.headers["Content-Security-Policy"], /default-src 'none'/);
  assert.match(res.headers["Content-Security-Policy"], /form-action https:\/\/chatgpt\.com\/chatgpt-acq-report/);

  // Zero client-side JS and no unescaped script or event-handler injection
  assert.doesNotMatch(res.body, /<script\b/i);
  const tagsWithoutQuotedValues = res.body.replace(/"[^"]*"/g, '""');
  assert.doesNotMatch(tagsWithoutQuotedValues, /<[^>]*\son[a-z]+\s*=/i);
  assert.match(res.body, /本机脚本已接管 · v0\.2\.0 · 只读观察/);
  assert.match(res.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(res.body, /plus&quot; onclick=&quot;evil\(\)/);
  assert.match(res.body, /<datalist id="observed-candidates">/);
});

test("GET ?format=json exports strictly valid unescaped JSON (fixes v0.1.0 &quot; bug)", () => {
  const store = createMemoryStore({
    [OBS_KEY]: JSON.stringify({
      schemaVersion: 1,
      version: "chatgpt-acq-v0.2.0",
      scannedResponses: 1,
      matchedResponses: 1,
      items: [{
        source: "json",
        productId: "com.openai.plus.monthly",
        plan: "plus",
        price: "$19.99",
        currency: "USD",
        period: "monthly",
        storefront: "US",
        count: 1,
        firstSeen: "2026-11-26T12:00:00.000Z",
        lastSeen: "2026-11-26T12:00:00.000Z"
      }],
      recentResponses: []
    })
  });

  const { res } = runReport({ url: REPORT_URL + "?format=json", store });
  assert.doesNotMatch(res.body, /&quot;/);
  const data = JSON.parse(res.body);
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.mode, "observe-only");
  assert.equal(data.reportVersion, "v0.2.0");
  assert.equal(data.config.profile, "balanced-observe");
  assert.equal(data.observations.items.length, 1);
  assert.equal(data.observations.items[0].productId, "com.openai.plus.monthly");
});

test("enforces method, Origin, Sec-Fetch-Site, Content-Type, body size, and header privacy", () => {
  const store = createMemoryStore();

  // Unsupported method & GET mutation attempts -> 405
  assert.equal(runReport({ method: "DELETE", store }).res.status, 405);
  assert.equal(runReport({ url: REPORT_URL + "?action=reset", store }).res.status, 405);
  assert.equal(runReport({ url: REPORT_URL + "?clear=1", store }).res.status, 405);

  // Wrong Origin -> 403
  assert.equal(postForm(store, { action: "clear" }, { Origin: "https://evil.example" }).res.status, 403);
  // Cross-site Sec-Fetch-Site -> 403
  assert.equal(postForm(store, { action: "clear" }, { "Sec-Fetch-Site": "cross-site" }).res.status, 403);
  // Wrong Content-Type -> 415
  assert.equal(postForm(store, { action: "clear" }, { "Content-Type": "application/json" }).res.status, 415);
  // Oversized form body -> 413
  const big = runReport({
    method: "POST",
    headers: { Origin: "https://chatgpt.com", "Content-Type": "application/x-www-form-urlencoded" },
    body: "action=upsert&pattern=" + "a".repeat(20001),
    store
  });
  assert.equal(big.res.status, 413);
  // Duplicate form keys -> 400
  const dup = runReport({
    method: "POST",
    headers: { Origin: "https://chatgpt.com", "Content-Type": "application/x-www-form-urlencoded" },
    body: "action=clear&action=reset",
    store
  });
  assert.equal(dup.res.status, 400);

  // Controller must NEVER read cookie or authorization headers
  let touchedForbidden = false;
  const guardedHeaders = {
    origin: "https://chatgpt.com",
    "sec-fetch-site": "same-origin",
    "content-type": "application/x-www-form-urlencoded",
    get cookie() { touchedForbidden = true; return "session=secret"; },
    get authorization() { touchedForbidden = true; return "Bearer secret"; }
  };
  const okRes = runReport({
    method: "POST",
    headers: guardedHeaders,
    body: "action=profile&revision=defaults-observe-v2&profile=strict-sku-only",
    store
  });
  assert.equal(okRes.res.status, 303);
  assert.equal(touchedForbidden, false);
});

test("supports full profile, toggle, rule CRUD, optimistic concurrency (409), reset, and clear without losing unrelated state", () => {
  const store = createMemoryStore({
    [OBS_KEY]: JSON.stringify({
      schemaVersion: 1,
      items: [{
        source: "json",
        productId: "com.openai.chatgpt.plus.monthly",
        plan: "plus",
        price: "$19.99",
        currency: "USD",
        period: "monthly",
        storefront: "US",
        count: 1,
        firstSeen: "2026-11-26T12:00:00.000Z",
        lastSeen: "2026-11-26T12:00:00.000Z"
      }],
      recentResponses: []
    })
  });

  // 1. Switch profile
  let state = getJson(store);
  const rev0 = state.config.revision;
  let r = postForm(store, { action: "profile", revision: rev0, profile: "broad-discovery" });
  assert.equal(r.res.status, 303);
  assert.equal(r.res.headers.Location, REPORT_URL + "?notice=profile");

  // Stale revision -> 409
  const stale = postForm(store, { action: "profile", revision: rev0, profile: "strict-sku-only" });
  assert.equal(stale.res.status, 409);

  // 2. Pause then resume
  state = getJson(store);
  assert.equal(state.config.profile, "broad-discovery");
  r = postForm(store, { action: "toggle", revision: state.config.revision, enabled: "0" });
  assert.equal(r.res.status, 303);
  assert.equal(r.res.headers.Location, REPORT_URL + "?notice=paused");
  state = getJson(store);
  assert.equal(state.config.enabled, false);

  r = postForm(store, { action: "toggle", revision: state.config.revision, enabled: "1" });
  assert.equal(r.res.status, 303);
  state = getJson(store);
  assert.equal(state.config.enabled, true);

  // 3. Add highlight rule
  r = postForm(store, {
    action: "upsert",
    revision: state.config.revision,
    id: "",
    ruleAction: "highlight",
    field: "productId",
    match: "prefix",
    pattern: "com.openai.chatgpt.",
    label: "iOS Plus",
    enabled: "1"
  });
  assert.equal(r.res.status, 303);
  state = getJson(store);
  assert.equal(state.config.rules.length, 1);
  const ruleId = state.config.rules[0].id;
  assert.equal(state.observations.items[0].ruleAction, "highlight");
  assert.equal(state.observations.items[0].ruleLabel, "iOS Plus");

  // Duplicate rule rejected with 400 and preserves draft
  const dupRule = postForm(store, {
    action: "upsert",
    revision: state.config.revision,
    id: "",
    ruleAction: "ignore",
    field: "productId",
    match: "prefix",
    pattern: "COM.OPENAI.CHATGPT.",
    label: "dup",
    enabled: "1"
  });
  assert.equal(dupRule.res.status, 400);
  assert.match(dupRule.res.body, /相同字段与匹配方式的规则已存在/);
  assert.match(dupRule.res.body, /COM\.OPENAI\.CHATGPT\./);

  // 4. Edit rule to disabled
  r = postForm(store, {
    action: "upsert",
    revision: state.config.revision,
    id: ruleId,
    ruleAction: "highlight",
    field: "productId",
    match: "prefix",
    pattern: "com.openai.chatgpt.",
    label: "iOS Plus"
  });
  assert.equal(r.res.status, 303);
  state = getJson(store);
  assert.equal(state.config.rules[0].enabled, false);
  assert.equal(state.observations.items[0].ruleAction, "");

  // 5. Delete rule
  r = postForm(store, { action: "delete", revision: state.config.revision, id: ruleId });
  assert.equal(r.res.status, 303);
  state = getJson(store);
  assert.equal(state.config.rules.length, 0);

  // 6. Clear observations preserves config (profile still broad-discovery)
  r = postForm(store, { action: "clear" });
  assert.equal(r.res.status, 303);
  assert.equal(r.res.headers.Location, REPORT_URL + "?notice=cleared");
  state = getJson(store);
  assert.equal(state.observations.items.length, 0);
  assert.equal(state.config.profile, "broad-discovery");

  // 7. Reset config restores defaults while preserving observations
  store.write(JSON.stringify({ schemaVersion: 1, items: [{ productId: "keep.me", count: 1 }] }), OBS_KEY);
  r = postForm(store, { action: "reset", revision: state.config.revision });
  assert.equal(r.res.status, 303);
  state = getJson(store);
  assert.equal(state.config.status, "default");
  assert.equal(state.config.profile, "balanced-observe");
  assert.equal(state.observations.items.length, 1);
  assert.equal(state.observations.items[0].productId, "keep.me");
});

test("handles corrupt config recovery and storage write/readback failures (503)", () => {
  // Corrupt config blocks profile/upsert until explicit reset
  const corruptStore = createMemoryStore({ [CFG_KEY]: "corrupt-json" });
  let state = getJson(corruptStore);
  assert.equal(state.config.status, "invalid");
  const blocked = postForm(corruptStore, { action: "profile", revision: "invalid", profile: "strict-sku-only" });
  assert.equal(blocked.res.status, 400);

  const recovered = postForm(corruptStore, { action: "reset", revision: "invalid" });
  assert.equal(recovered.res.status, 303);
  state = getJson(corruptStore);
  assert.equal(state.config.status, "default");

  // Silent write failure -> 503
  const failingWriteStore = {
    read() { return null; },
    write() { return false; }
  };
  const failRes = postForm(failingWriteStore, {
    action: "profile",
    revision: "defaults-observe-v2",
    profile: "strict-sku-only"
  });
  assert.equal(failRes.res.status, 503);
  assert.match(failRes.res.body, /未通过回读核对/);
});

test("enforces 30-rule limit and exact > longest-prefix / productId > plan precedence", () => {
  const store = createMemoryStore({
    [OBS_KEY]: JSON.stringify({
      schemaVersion: 1,
      items: [{
        source: "json",
        productId: "com.openai.chatgpt.plus.monthly",
        plan: "plus",
        price: "$19.99",
        currency: "USD",
        period: "monthly",
        storefront: "US",
        count: 1
      }],
      recentResponses: []
    })
  });

  const add = (fields) => {
    const rev = getJson(store).config.revision;
    return postForm(store, Object.assign({ action: "upsert", revision: rev, id: "", enabled: "1" }, fields));
  };

  assert.equal(add({ ruleAction: "highlight", field: "productId", match: "prefix", pattern: "com.openai.", label: "短前缀" }).res.status, 303);
  assert.equal(add({ ruleAction: "highlight", field: "productId", match: "prefix", pattern: "com.openai.chatgpt.", label: "长前缀" }).res.status, 303);
  assert.equal(getJson(store).observations.items[0].ruleLabel, "长前缀");

  // Exact plan rule beats prefix productId rule; exact productId beats exact plan
  assert.equal(add({ ruleAction: "highlight", field: "plan", match: "exact", pattern: "plus", label: "精确Plan" }).res.status, 303);
  assert.equal(getJson(store).observations.items[0].ruleLabel, "精确Plan");

  assert.equal(add({ ruleAction: "highlight", field: "productId", match: "exact", pattern: "com.openai.chatgpt.plus.monthly", label: "精确SKU" }).res.status, 303);
  assert.equal(getJson(store).observations.items[0].ruleLabel, "精确SKU");

  // Fill up to 30 rules, then 31st must fail with 400
  for (let i = 4; i < 30; i += 1) {
    assert.equal(add({ ruleAction: "highlight", field: "plan", match: "exact", pattern: "plan-" + i, label: "L" + i }).res.status, 303);
  }
  assert.equal(getJson(store).config.rules.length, 30);
  const overLimit = add({ ruleAction: "highlight", field: "plan", match: "exact", pattern: "plan-31", label: "overflow" });
  assert.equal(overLimit.res.status, 400);
  assert.match(overLimit.res.body, /最多保存 30 条/);
});

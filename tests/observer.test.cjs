"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const OBSERVER_SRC = fs.readFileSync(path.join(ROOT, "scripts/chatgpt-acq.js"), "utf8");
const SGMODULE_SRC = fs.readFileSync(path.join(ROOT, "ChatGPT-ACQ.sgmodule"), "utf8");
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

function runObserver({ url, body, store, logs }) {
  const mem = store || createMemoryStore();
  const capturedLogs = logs || [];
  let doneCalled = 0;
  let doneArg;
  const sandbox = {
    $request: url === undefined ? undefined : { url },
    $response: body === undefined ? {} : { body },
    $persistentStore: mem,
    $done(arg) {
      doneCalled += 1;
      doneArg = arg;
    },
    console: {
      log(...parts) {
        capturedLogs.push(parts.join(" "));
      }
    }
  };
  vm.runInNewContext(OBSERVER_SRC, sandbox, { filename: "scripts/chatgpt-acq.js" });
  return { doneCalled, doneArg, store: mem, logs: capturedLogs };
}

function readObs(store) {
  const raw = store.read(OBS_KEY);
  return raw ? JSON.parse(raw) : null;
}

function makeConfigRecord(overrides) {
  return JSON.stringify(Object.assign({
    schemaVersion: 1,
    revision: "a".repeat(48),
    updatedAt: "2026-11-26T12:00:00.000Z",
    customized: true,
    enabled: true,
    profile: "balanced-observe",
    rules: []
  }, overrides));
}

test("sgmodule uses valid Shadowrocket syntax, UDP 443 fallback, and narrowed non-chat patterns", () => {
  assert.match(SGMODULE_SRC, /^#!system=ios$/m);
  assert.match(SGMODULE_SRC, /^AND,\(\(PROTOCOL,UDP\),\(DEST-PORT,443\)\),REJECT-NO-DROP$/m);
  assert.match(SGMODULE_SRC, /^hostname\s*=\s*%APPEND%\s+api\.openai\.com,\s*chatgpt\.com,\s*ios\.chat\.openai\.com$/m);

  assert.doesNotMatch(SGMODULE_SRC, /requires-body=true/);
  assert.doesNotMatch(SGMODULE_SRC, /\btag=/);

  const obsLine = SGMODULE_SRC.split(/\r?\n/).find(l => l.startsWith("chatgpt-acq = "));
  const repLine = SGMODULE_SRC.split(/\r?\n/).find(l => l.startsWith("chatgpt-acq-report = "));
  assert.ok(obsLine, "chatgpt-acq script entry must exist");
  assert.ok(repLine, "chatgpt-acq-report script entry must exist");

  assert.match(obsLine, /type=http-response/);
  assert.match(obsLine, /requires-body=1/);
  assert.match(obsLine, /max-size=0/);
  assert.match(repLine, /type=http-request/);
  assert.match(repLine, /requires-body=1/);
  assert.match(repLine, /max-size=0/);

  const obsPattern = new RegExp(obsLine.match(/pattern=([^,]+)/)[1]);
  const repPattern = new RegExp(repLine.match(/pattern=([^,]+)/)[1]);

  // Must match subscription/billing/pricing endpoints
  assert.ok(obsPattern.test("https://chatgpt.com/backend-api/subscriptions"));
  assert.ok(obsPattern.test("https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27"));
  assert.ok(obsPattern.test("https://api.openai.com/v1/billing/pricing?region=US"));
  assert.ok(obsPattern.test("https://ios.chat.openai.com/backend-api/payments/plans"));

  // Must NOT match streaming chat or static assets
  assert.equal(obsPattern.test("https://chatgpt.com/backend-api/conversation"), false);
  assert.equal(obsPattern.test("https://chatgpt.com/backend-api/f/conversation"), false);
  assert.equal(obsPattern.test("https://api.openai.com/v1/chat/completions"), false);
  assert.equal(obsPattern.test("https://chatgpt.com/assets/main.js"), false);
  assert.equal(obsPattern.test("https://chatgpt.com/chatgpt-acq-report"), false);

  // Report pattern supports trailing slash and query params
  assert.ok(repPattern.test("https://chatgpt.com/chatgpt-acq-report"));
  assert.ok(repPattern.test("https://chatgpt.com/chatgpt-acq-report/"));
  assert.ok(repPattern.test("https://chatgpt.com/chatgpt-acq-report?format=json"));
  assert.ok(repPattern.test("https://chatgpt.com/chatgpt-acq-report?notice=saved"));
  assert.equal(repPattern.test("https://chatgpt.com/chatgpt-acq-report-other"), false);
});

test("observer strictly calls $done({}) on every code path without returning a body", () => {
  const cases = [
    { url: "https://chatgpt.com/backend-api/subscriptions", body: JSON.stringify({ product_id: "com.openai.plus.m", price: "$19.99" }) },
    { url: "https://chatgpt.com/backend-api/subscriptions", body: "<html>not json</html>" },
    { url: "https://chatgpt.com/backend-api/subscriptions", body: undefined },
    { url: "https://chatgpt.com/backend-api/subscriptions", body: "x".repeat(2000001) },
    { url: "https://chatgpt.com/backend-api/conversation", body: JSON.stringify({ product_id: "ignored" }) },
    { url: "https://chatgpt.com/chatgpt-acq-report", body: JSON.stringify({ product_id: "ignored" }) },
    { url: "https://example.com/billing", body: JSON.stringify({ product_id: "ignored" }) }
  ];

  for (const input of cases) {
    const res = runObserver(input);
    assert.equal(res.doneCalled, 1);
    assert.equal(typeof res.doneArg, "object");
    assert.notEqual(res.doneArg, null);
    assert.deepEqual(Object.keys(res.doneArg), []);
    assert.equal(Object.prototype.hasOwnProperty.call(res.doneArg, "body"), false);
  }
});

test("extracts explicit products, nested price objects, and XSSI-prefixed JSON while suppressing generic noise", () => {
  const store = createMemoryStore();
  const payload = ")]}'\n" + JSON.stringify({
    entitlements: [
      {
        apple_product_id: "com.openai.chatgpt.plus.monthly",
        plan_type: "plus",
        price: { formatted: "$19.99", currency_code: "usd" },
        billing_period: "monthly",
        storefront_country: "us"
      },
      {
        // Generic invoice-like noise: name + amount without product_id or explicit plan field -> must be ignored
        name: "API Credit Top-up",
        amount: 500
      },
      {
        // Explicit plan + price in balanced mode -> accepted
        plan_id: "chatgptpro",
        display_price: "$200.00",
        currency: "usd",
        billing_interval: "month"
      }
    ]
  });

  runObserver({ url: "https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27?foo=bar", body: payload, store });
  const obs = readObs(store);
  assert.equal(obs.schemaVersion, 1);
  assert.equal(obs.version, "chatgpt-acq-v0.2.0");
  assert.equal(obs.scannedResponses, 1);
  assert.equal(obs.matchedResponses, 1);
  assert.equal(obs.items.length, 2);

  const plus = obs.items.find(i => i.productId === "com.openai.chatgpt.plus.monthly");
  assert.ok(plus);
  assert.equal(plus.plan, "plus");
  assert.equal(plus.price, "$19.99");
  assert.equal(plus.currency, "USD");
  assert.equal(plus.period, "monthly");
  assert.equal(plus.storefront, "US");
  assert.equal(plus.source, "json");
  assert.equal(plus.count, 1);

  const pro = obs.items.find(i => i.plan === "chatgptpro");
  assert.ok(pro);
  assert.equal(pro.price, "$200.00");
  assert.equal(pro.currency, "USD");

  // Second arrival increments counts and records known-items
  runObserver({ url: "https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27", body: payload, store });
  const obs2 = readObs(store);
  assert.equal(obs2.scannedResponses, 2);
  assert.equal(obs2.items.length, 2);
  assert.equal(obs2.items.find(i => i.productId === "com.openai.chatgpt.plus.monthly").count, 2);
  assert.equal(obs2.recentResponses[0].status, "new-items");
  assert.equal(obs2.recentResponses[1].status, "known-items");
});

test("strict-sku-only profile excludes heuristic plan+price items; broad-discovery decodes escaped dot tokens", () => {
  const strictStore = createMemoryStore({
    [CFG_KEY]: makeConfigRecord({ profile: "strict-sku-only" })
  });
  runObserver({
    url: "https://chatgpt.com/backend-api/pricing",
    body: JSON.stringify({
      items: [
        { plan_id: "plus", price: "$20", currency: "USD", period: "month" },
        { product_id: "com.openai.plus.v1", price: "$20" }
      ]
    }),
    store: strictStore
  });
  const strictObs = readObs(strictStore);
  assert.equal(strictObs.items.length, 1);
  assert.equal(strictObs.items[0].productId, "com.openai.plus.v1");

  const broadStore = createMemoryStore({
    [CFG_KEY]: makeConfigRecord({ profile: "broad-discovery" })
  });
  runObserver({
    url: "https://chatgpt.com/pricing",
    body: '<script>window.__SKU__="com\\u002eopenai\\u002echatgpt&#46;pro&period;monthly"; var a="com.openai.bundle.js"; var b="com.openai.com";</script>',
    store: broadStore
  });
  const broadObs = readObs(broadStore);
  assert.equal(broadObs.nonJsonResponses, 1);
  assert.equal(broadObs.items.length, 1);
  assert.equal(broadObs.items[0].productId, "com.openai.chatgpt.pro.monthly");
  assert.equal(broadObs.items[0].source, "token");
  assert.equal(broadObs.recentResponses[0].parseMode, "token");
  assert.equal(broadObs.recentResponses[0].status, "new-items");
});

test("redacts dynamic IDs in routes and strips sensitive tokens/emails from extracted metadata", () => {
  const store = createMemoryStore();
  const body = JSON.stringify({
    product_id: "com.openai.team.m",
    plan_name: "user@example.com",
    price: "sk-proj-1234567890abcdef",
    currency: "Bearer secret_token_value",
    period: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig",
    storefront: "US"
  });

  runObserver({
    url: "https://api.openai.com/v1/billing/subscriptions/sub_1PxyzABC987654?session=secret&email=a@b.com",
    body,
    store
  });
  runObserver({
    url: "https://chatgpt.com/checkout/cs_live_abcdef1234567890/550e8400-e29b-41d4-a716-446655440000",
    body: "{}",
    store
  });

  const obs = readObs(store);
  assert.equal(obs.recentResponses[0].route, "/v1/billing/subscriptions/:id");
  assert.equal(obs.recentResponses[1].route, "/checkout/:id/:id");

  const item = obs.items[0];
  assert.equal(item.productId, "com.openai.team.m");
  assert.equal(item.plan, "");
  assert.equal(item.price, "");
  assert.equal(item.currency, "");
  assert.equal(item.period, "");
  assert.equal(item.storefront, "US");
});

test("tracks non-text, oversized, no-items, ignore rules, paused state, and 300-item / 20-event limits", () => {
  const store = createMemoryStore({
    [CFG_KEY]: makeConfigRecord({
      rules: [
        {
          id: "rule-ignore-test",
          action: "ignore",
          field: "productId",
          match: "prefix",
          pattern: "com.openai.test.",
          label: "测试噪声",
          enabled: true
        }
      ]
    })
  });

  runObserver({ url: "https://chatgpt.com/backend-api/billing", body: undefined, store });
  runObserver({ url: "https://chatgpt.com/backend-api/billing", body: "a".repeat(2000001), store });
  runObserver({ url: "https://chatgpt.com/backend-api/billing", body: JSON.stringify({ ok: true }), store });
  runObserver({
    url: "https://chatgpt.com/backend-api/billing",
    body: JSON.stringify({
      offers: [
        { product_id: "com.openai.test.sandbox" },
        { product_id: "com.openai.real.plus" }
      ]
    }),
    store
  });

  let obs = readObs(store);
  assert.equal(obs.nonTextResponses, 1);
  assert.equal(obs.oversizedResponses, 1);
  assert.equal(obs.scannedResponses, 3);
  assert.equal(obs.matchedResponses, 1);
  assert.equal(obs.ignoredHits, 1);
  assert.equal(obs.items.length, 1);
  assert.equal(obs.items[0].productId, "com.openai.real.plus");
  assert.deepEqual(obs.recentResponses.map(e => e.status), ["non-text", "oversized", "no-items", "new-items"]);
  assert.equal(obs.recentResponses[3].ignoredCount, 1);

  // Fill up to 300 items and verify limit-reached + truncation
  const prefilled = [];
  for (let i = 0; i < 300; i += 1) {
    prefilled.push({
      signature: `sku.${i}|||||`,
      source: "json",
      productId: `sku.${i}`,
      plan: "",
      price: "",
      currency: "",
      period: "",
      storefront: "",
      count: 1,
      firstSeen: "2026-11-26T00:00:00.000Z",
      lastSeen: "2026-11-26T00:00:00.000Z"
    });
  }
  store.write(JSON.stringify({ schemaVersion: 1, items: prefilled, recentResponses: [] }), OBS_KEY);
  runObserver({
    url: "https://chatgpt.com/backend-api/products",
    body: JSON.stringify({ list: [{ product_id: "sku.0" }, { product_id: "sku.overflow1" }, { product_id: "sku.overflow2" }] }),
    store
  });
  obs = readObs(store);
  assert.equal(obs.items.length, 300);
  assert.equal(obs.truncated, true);
  assert.equal(obs.items.find(i => i.productId === "sku.0").count, 2);
  assert.equal(obs.recentResponses[0].status, "limit-reached");
  assert.equal(obs.recentResponses[0].omittedCount, 2);

  // 20-event ring buffer
  for (let n = 0; n < 25; n += 1) {
    runObserver({ url: "https://chatgpt.com/backend-api/plans", body: "{}", store });
  }
  obs = readObs(store);
  assert.equal(obs.recentResponses.length, 20);

  // Paused config makes zero writes
  const beforePaused = store.read(OBS_KEY);
  store.write(makeConfigRecord({ enabled: false }), CFG_KEY);
  runObserver({
    url: "https://chatgpt.com/backend-api/plans",
    body: JSON.stringify({ product_id: "com.openai.should.not.write" }),
    store
  });
  assert.equal(store.read(OBS_KEY), beforePaused);
});

test("handles corrupt config and unavailable storage safely while keeping v0.1.0 items compatible", () => {
  // v0.1.0 compatibility (items without source field)
  const legacyStore = createMemoryStore({
    [OBS_KEY]: JSON.stringify({
      schemaVersion: 1,
      items: [{
        signature: "old.sku|plus|$20|USD|month|US",
        productId: "old.sku",
        plan: "plus",
        price: "$20",
        currency: "USD",
        period: "month",
        storefront: "US",
        count: 3,
        firstSeen: "2026-11-25T10:00:00.000Z",
        lastSeen: "2026-11-25T10:05:00.000Z"
      }],
      events: []
    })
  });
  runObserver({ url: "https://chatgpt.com/backend-api/plans", body: "{}", store: legacyStore });
  const migrated = readObs(legacyStore);
  assert.equal(migrated.items.length, 1);
  assert.equal(migrated.items[0].productId, "old.sku");
  assert.equal(migrated.items[0].source, "json");
  assert.equal(migrated.items[0].count, 3);

  // Corrupt config records config-error and passes through
  const corruptStore = createMemoryStore({ [CFG_KEY]: "{not-valid-json" });
  const res1 = runObserver({
    url: "https://chatgpt.com/backend-api/plans",
    body: JSON.stringify({ product_id: "com.openai.x" }),
    store: corruptStore
  });
  assert.deepEqual(Object.keys(res1.doneArg), []);
  const errObs = readObs(corruptStore);
  assert.equal(errObs.items.length, 0);
  assert.equal(errObs.recentResponses[0].status, "config-error");

  // Throwing storage never breaks pass-through
  const brokenStore = {
    read() { throw new Error("boom"); },
    write() { throw new Error("boom"); }
  };
  const res2 = runObserver({
    url: "https://chatgpt.com/backend-api/plans",
    body: JSON.stringify({ product_id: "com.openai.x" }),
    store: brokenStore
  });
  assert.deepEqual(Object.keys(res2.doneArg), []);
});

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const check = args.includes("--check");
assert(args.every(arg => arg === "--check"), "Usage: node tools/build-scripts.cjs [--check]");

const begin = "// BEGIN GENERATED OBSERVER CONFIG";
const end = "// END GENERATED OBSERVER CONFIG";

function normalizeLF(text) {
  return text.replace(/\r\n/g, "\n");
}

const engine = normalizeLF(fs.readFileSync(path.join(root, "lib/observer-config.js"), "utf8")).trimEnd();
const block = begin + "\n" + engine + "\n" + end;

function withObserverConfig(content, filename) {
  const normalized = normalizeLF(content);
  const start = normalized.indexOf(begin);
  const finish = normalized.indexOf(end);
  assert(start !== -1 && finish > start, filename + " must contain the observer config markers");
  assert(
    normalized.indexOf(begin, start + begin.length) === -1 &&
      normalized.indexOf(end, finish + end.length) === -1,
    filename + " must contain exactly one observer config block"
  );
  return normalized.slice(0, start) + block + normalized.slice(finish + end.length);
}

const targets = [
  "scripts/chatgpt-acq.js",
  "scripts/chatgpt-report.js"
];

for (const relPath of targets) {
  const fullPath = path.join(root, relPath);
  assert(fs.existsSync(fullPath), relPath + " is missing");
  const originalRaw = fs.readFileSync(fullPath, "utf8");
  const original = normalizeLF(originalRaw);
  const expected = withObserverConfig(original, relPath);
  if (check) {
    assert.equal(original, expected, relPath + " is out of sync; run node tools/build-scripts.cjs");
  } else if (originalRaw !== expected) {
    fs.writeFileSync(fullPath, expected, "utf8");
  }
  console.log((check ? "Verified " : "Generated ") + relPath);
}

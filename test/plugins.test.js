"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { discover, readManifest } = require("../src/main/plugins");

test("bundled plugins in this repo all have valid manifests", () => {
  const dir = path.join(__dirname, "..", "plugins");
  const found = discover(dir, path.join(os.tmpdir(), "no-such-dir"));
  assert.ok(found.length >= 5);
  for (const p of found) assert.ok(!p.error, p.id + ": " + p.error);
  assert.ok(found.find((p) => p.id === "ollama-chat" && p.enabled === false), "ollama-chat is off by default");
  assert.ok(found.find((p) => p.id === "daily-notes" && p.enabled === true));
});

test("user plugins are off until enabled; broken manifests are reported", () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "sb-plug-"));
  fs.mkdirSync(path.join(user, "mine")); fs.writeFileSync(path.join(user, "mine", "manifest.json"), JSON.stringify({ id: "mine", name: "Mine", version: "1.0.0" })); fs.writeFileSync(path.join(user, "mine", "main.js"), "");
  fs.mkdirSync(path.join(user, "bad")); fs.writeFileSync(path.join(user, "bad", "manifest.json"), "{ nope");
  let found = discover(path.join(os.tmpdir(), "none"), user);
  assert.strictEqual(found.find((p) => p.id === "mine").enabled, false);
  assert.ok(found.find((p) => p.id === "bad").error);
  found = discover(path.join(os.tmpdir(), "none"), user, { mine: true });
  assert.strictEqual(found.find((p) => p.id === "mine").enabled, true);
});

test("manifest validation", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sb-man-"));
  fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify({ id: "Bad Id", name: "x", version: "1" }));
  assert.ok(readManifest(d).error.includes("id"));
});

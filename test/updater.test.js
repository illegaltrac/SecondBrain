"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { newer } = require("../src/main/updater");

test("newer compares versions numerically, ignoring a leading v", () => {
  assert.equal(newer("v0.3.0", "0.2.0"), true);
  assert.equal(newer("0.10.0", "0.9.9"), true);
  assert.equal(newer("0.2.0", "0.2.0"), false);
  assert.equal(newer("0.2.0", "0.3.0"), false);
  assert.equal(newer("1.0.0-beta", "0.9.0"), true);
});

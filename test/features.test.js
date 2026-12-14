"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { scanVault } = require("../src/main/indexer");
const S = require("../src/main/search");
const { Stats, est } = require("../src/main/tokens");
const community = require("../src/main/community");
const builder = require("../src/main/plugin-builder");
const { startApi } = require("../src/main/api");

const LONG = "# Shop Design\n\nIntro line about the shop.\n\n## Prices\n\nA fish costs 10 coins. A magnet costs 250 coins.\n\n## Perks\n\nPerks are bought with gems. " + "Filler sentence about nothing. ".repeat(200) + "\n\n## Notes\n\nSee [[Home]].\n";
function vault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sb-feat-"));
  const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), t); };
  w("Home.md", "# Home\nWelcome. [[Shop Design]] [[Private/Diary]]\n#hub");
  w("Shop Design.md", LONG);
  w("Private/Diary.md", "# Diary\nSecret plans about the shop. [[Home]]");
  return root;
}

// ---------- token-saving retrieval ----------
test("outline lists headings with token costs; section returns only that part", () => {
  const o = S.outlineOf(LONG);
  assert.deepStrictEqual(o.map((h) => h.title), ["Shop Design", "Prices", "Perks", "Notes"]);
  assert.ok(o[2].tokens > o[1].tokens * 5, "the Perks section is much bigger");
  const sec = S.sectionOf(LONG, "prices");
  assert.ok(sec.includes("250 coins") && !sec.includes("Filler"));
  assert.strictEqual(S.sectionOf(LONG, "nope"), null);
});

test("passages returns short windows around matches, far smaller than the note", () => {
  const p = S.passages(LONG, ["magnet"], 600);
  assert.ok(p.includes("magnet") && p.length < 700);
});

test("contextBlock stays inside the token budget and reports naive vs served", async () => {
  const root = vault(); const { notes } = await scanVault(root);
  const c = S.contextBlock(notes, root, "how much does a magnet cost in the shop", 6, undefined, { maxTokens: 600 });
  assert.ok(c.paths.includes("Shop Design.md"));
  assert.ok(c.served <= 700, "served " + c.served);
  assert.ok(c.naive > c.served * 2, `naive ${c.naive} should dwarf served ${c.served}`);
});

test("contextBlock never resends an unchanged note to the same session", async () => {
  const root = vault(); const { notes } = await scanVault(root); const seen = new Map();
  const first = S.contextBlock(notes, root, "magnet cost shop", 3, undefined, { maxTokens: 800, seen });
  const second = S.contextBlock(notes, root, "magnet cost shop", 3, undefined, { maxTokens: 800, seen });
  assert.ok(second.text.includes("already sent this session"));
  assert.ok(second.served < first.served);
});

test("vaultMap is one compact screen", async () => {
  const root = vault(); const { notes, links, inbound } = await scanVault(root);
  const m = S.vaultMap(notes, links, inbound, "Test");
  assert.ok(m.text.startsWith("Vault: Test | 3 notes"));
  assert.ok(est(m.text) < 500);
});

test("Stats counts served vs naive and never reports negative savings", () => {
  const st = new Stats(path.join(os.tmpdir(), "sb-stats-" + Date.now() + ".json"));
  st.record({ who: "A", served: 100, naive: 1000 });
  st.record({ who: "B", served: 50, naive: 10 });
  const snap = st.snapshot();
  assert.strictEqual(snap.total.calls, 2);
  assert.strictEqual(snap.total.saved, 900);
  assert.strictEqual(snap.byAgent.A.saved, 900);
  assert.strictEqual(snap.byAgent.B.saved, 0);
});

// ---------- plugin builder + community ----------
test("plugin builder parses tolerant fences and explains failures", () => {
  const ok = builder.parse('Here you go:\n```json manifest.json\n{"id":"hello-x","name":"Hello"}\n```\n```javascript title="main.js"\nSecondBrain.definePlugin({ activate(api){} });\n```');
  assert.strictEqual(ok.manifest.id, "hello-x");
  assert.ok(ok.main.includes("definePlugin"));
  assert.throws(() => builder.parse("Not logged in. Please run claude auth login"), /not logged in/i);
  assert.throws(() => builder.parse("I need more information about the picture"), /I need more information/);
});

test("community bundles validate, verify checksums and install switched off", () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), "sb-p-"));
  fs.writeFileSync(path.join(src, "manifest.json"), JSON.stringify({ id: "demo", name: "Demo", version: "1.0.0" }));
  fs.writeFileSync(path.join(src, "main.js"), "SecondBrain.definePlugin({ activate(){} });");
  const bundle = community.packDir(src);
  const text = community.serialize(bundle), sha = community.sha256(text);
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "sb-u-"));
  assert.throws(() => community.installBundle(user, text, { expectSha: "0".repeat(64) }), /Checksum mismatch/);
  const r = community.installBundle(user, text, { expectSha: sha });
  assert.ok(fs.existsSync(path.join(r.dir, "main.js")));
  assert.throws(() => community.installBundle(user, text), /already installed/);
  assert.strictEqual(community.entryFor(bundle).sha256, sha);
});

test("community validation rejects path tricks, bad ids and missing definePlugin", () => {
  const mk = (files, id = "ok-id") => ({ format: community.FORMAT, manifest: { id, name: "x", version: "1" }, files });
  assert.throws(() => community.validateBundle(mk({ "../evil.js": "x", "main.js": "SecondBrain.definePlugin()" })), /not allowed/);
  assert.throws(() => community.validateBundle(mk({ "main.js": "SecondBrain.definePlugin()" }, "Bad Id")), /id/);
  assert.throws(() => community.validateBundle(mk({ "main.js": "alert(1)" })), /definePlugin/);
});

test("the bundled seed registry's checksums match its bundles", async () => {
  const dir = path.join(__dirname, "..", "community");
  const reg = await community.loadRegistry(path.join(dir, "registry.json"));
  assert.ok(reg.plugins.length >= 2);
  for (const p of reg.plugins) assert.strictEqual(community.sha256(fs.readFileSync(path.join(dir, p.bundle), "utf8")), p.sha256, p.id);
});

// ---------- API security and savings ----------
function request(port, pathname, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pathname, method, headers }, (res) => { let t = ""; res.on("data", (c) => (t += c)); res.on("end", () => resolve({ status: res.statusCode, text: t })); });
    req.on("error", reject); if (body) req.write(body); req.end();
  });
}

test("API: reads are measured, hidden folders vanish, control needs the token and per-permission switches", async () => {
  const root = vault(); const { notes, links, inbound } = await scanVault(root);
  const written = [];
  const state = {
    vault: root, notes, links, inbound, indexing: false, lastIndexMs: 1, reindex() {},
    stats: new Stats(path.join(os.tmpdir(), "sb-api-stats-" + Date.now() + ".json")),
    control: { enabled: true, token: "secret-token" },
    settings: { hiddenFolders: ["Private"], agentPerms: { write: false } },
    ops: { bridge: async (type) => ({ ok: true, type }), write: async (p, t) => { written.push(p); return { ok: true, path: p }; }, append: async () => ({ ok: true }), replace: async () => ({ ok: true }) },
    activity() {},
  };
  const port = 48700 + Math.floor(Math.random() * 200);
  const server = startApi(() => state, port);
  await new Promise((r) => server.once("listening", r));
  try {
    const ctx = await request(port, "/context?q=" + encodeURIComponent("magnet cost shop") + "&max_tokens=600", { headers: { "x-sb-agent": "Tester" } });
    assert.strictEqual(ctx.status, 200);
    assert.ok(ctx.text.includes("250 coins"));
    assert.ok(!ctx.text.includes("Secret plans"), "hidden folder content never leaves");
    assert.ok(state.stats.snapshot().byAgent.Tester.saved > 0, "measured under the agent's name");

    const hidden = await request(port, "/note?path=Private/Diary.md");
    assert.strictEqual(hidden.status, 404);
    const sec = await request(port, "/note?path=Shop%20Design&section=Prices");
    assert.ok(sec.text.includes("250 coins") && !sec.text.includes("Filler"));
    const out = await request(port, "/outline?path=Shop%20Design");
    assert.ok(out.text.includes("Prices"));

    assert.strictEqual((await request(port, "/state")).status, 401);
    assert.strictEqual((await request(port, "/state", { headers: { authorization: "Bearer nope" } })).status, 401);
    assert.strictEqual((await request(port, "/state", { headers: { authorization: "Bearer secret-token" } })).status, 200);
    const w = await request(port, "/write", { method: "POST", headers: { authorization: "Bearer secret-token", "content-type": "application/json" }, body: JSON.stringify({ path: "a.md", text: "x" }) });
    assert.strictEqual(w.status, 403, "write permission is off");
    assert.deepStrictEqual(written, []);
    state.settings.agentPerms = { write: true };
    const w2 = await request(port, "/write", { method: "POST", headers: { authorization: "Bearer secret-token", "content-type": "application/json" }, body: JSON.stringify({ path: "Private/x.md", text: "x" }) });
    assert.strictEqual(w2.status, 403, "cannot write into a hidden folder");
    const w3 = await request(port, "/write", { method: "POST", headers: { authorization: "Bearer secret-token", "content-type": "application/json" }, body: JSON.stringify({ path: "ok.md", text: "x" }) });
    assert.strictEqual(w3.status, 200);
    state.control.enabled = false;
    assert.strictEqual((await request(port, "/state", { headers: { authorization: "Bearer secret-token" } })).status, 403);

    const bad = await request(port, "/status", { headers: { host: "evil.example.com" } });
    assert.strictEqual(bad.status, 403, "a web page using DNS rebinding is refused");
  } finally { server.close(); }
});

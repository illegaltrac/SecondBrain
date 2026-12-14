"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { scanVault, extractTags, resolveLinks } = require("../src/main/indexer");
const S = require("../src/main/search");

function makeVault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sb-test-"));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  w("Home.md", "# Home\nSee [[Dragon Fish]] and [[notes/Shop Design|the shop]].\n#hub");
  w("Dragon Fish.md", "---\ntags: [fish, boss]\n---\n# Dragon Fish\nA giant fish. Back to [[Home]].");
  w("notes/Shop Design.md", "# Shop\nPrices live here. Related: [[Dragon Fish]] [[Missing Note]]");
  w("assets/pic.png", "not a note");
  w(".obsidian/ignored.md", "# hidden");
  w("node_modules/x/readme.md", "# skip");
  return root;
}

test("extractTags reads inline, list and body tags", () => {
  assert.deepStrictEqual(extractTags("---\ntags: [a, b]\n---\nhello #c").sort(), ["a", "b", "c"]);
  assert.deepStrictEqual(extractTags("---\ntags:\n  - x\n  - y\n---\n").sort(), ["x", "y"]);
  assert.deepStrictEqual(extractTags("# Heading is not a tag"), []);
});

test("scanVault finds notes, skips dot and tool folders, resolves links", async () => {
  const root = makeVault();
  const { notes, links, inbound } = await scanVault(root);
  assert.deepStrictEqual(notes.map((n) => n.path).sort(), ["Dragon Fish.md", "Home.md", "notes/Shop Design.md"]);
  assert.deepStrictEqual(Object.keys(links["Home.md"]).sort(), ["Dragon Fish.md", "notes/Shop Design.md"]);
  assert.ok(!("Missing Note.md" in (links["notes/Shop Design.md"] || {})), "unresolved links are ignored");
  assert.deepStrictEqual(inbound.get("Dragon Fish.md").sort(), ["Home.md", "notes/Shop Design.md"]);
  const home = notes.find((n) => n.path === "Home.md");
  assert.ok(home.tags.includes("hub") && home.words > 5);
});

test("search ranks title hits first and needs every word", async () => {
  const root = makeVault();
  const { notes } = await scanVault(root);
  const r = S.search(notes, root, "dragon");
  assert.strictEqual(r[0].path, "Dragon Fish.md");
  assert.strictEqual(S.search(notes, root, "dragon zzzmissing").length, 0);
  assert.ok(S.search(notes, root, "prices").some((h) => h.path === "notes/Shop Design.md"));
});

test("searchRelaxed ignores filler words in questions", async () => {
  const root = makeVault();
  const { notes } = await scanVault(root);
  const r = S.searchRelaxed(notes, "what is the price of the shop design?", 3);
  assert.strictEqual(r[0].path, "notes/Shop Design.md");
});

test("backlinks return the linking notes with context", async () => {
  const root = makeVault();
  const { notes, inbound } = await scanVault(root);
  const b = S.backlinks(inbound, root, "Home.md");
  assert.deepStrictEqual(b.map((x) => x.path), ["Dragon Fish.md"]);
  assert.ok(b[0].ctx.includes("[[Home]]"));
});

test("resolveNote accepts titles and paths", async () => {
  const root = makeVault();
  const { notes } = await scanVault(root);
  assert.strictEqual(S.resolveNote(notes, "shop design").path, "notes/Shop Design.md");
  assert.strictEqual(S.resolveNote(notes, "notes/Shop Design.md").path, "notes/Shop Design.md");
  assert.strictEqual(S.resolveNote(notes, "nope"), null);
});

test("crawl remembers note-free folders and skips them next time", async () => {
  const root = makeVault();
  for (let i = 0; i < 160; i++) fs.writeFileSync(path.join(root, "assets", "f" + i + ".png"), "x");
  const cache = path.join(root, "empty.json");
  const { crawl } = require("../src/main/indexer");
  await crawl(root, { cacheFile: cache });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(cache, "utf8")).dirs, ["assets"]);
  const seen = [];
  await crawl(root, { cacheFile: cache, onProgress: (p) => seen.push(p) });
  const again = await crawl(root, { cacheFile: cache });
  assert.strictEqual(again.length, 3);
});

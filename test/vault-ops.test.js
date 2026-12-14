"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const ops = require("../src/main/vault-ops");
const { scanVault } = require("../src/main/indexer");

function vault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sb-ops-"));
  const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), t); };
  w("Home.md", "# Home\nSee [[Dragon Fish]], [[Dragon Fish|the dragon]], [[Dragon Fish#Habitat]] and [[Bosses/Dragon Fish]].\n![[pic.png]]");
  w("Dragon Fish.md", "# Dragon Fish\n## Habitat\nBack to [[Home]].");
  w("Bosses/Kraken.md", "# Kraken\nRelated: [[Dragon Fish]] and [[Home]]");
  w("Bosses/Dragon Fish.md", "# Other dragon\nA different note with the same title.");
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("rewriteLinks keeps aliases and headings, leaves other notes alone, ignores ambiguous titles", () => {
  const moves = new Map([["Dragon Fish.md", "Dragon Fish Renamed.md"]]);
  const owner = (t) => (t === "dragon fish" ? "Dragon Fish.md" : undefined);
  const r = ops.rewriteLinks("[[Dragon Fish]] [[Dragon Fish|alias]] [[Dragon Fish#Habitat]] [[Other]]", moves, owner);
  assert.strictEqual(r.text, "[[Dragon Fish Renamed]] [[Dragon Fish Renamed|alias]] [[Dragon Fish Renamed#Habitat]] [[Other]]");
  assert.ok(r.changed);
  const same = ops.rewriteLinks("[[Dragon Fish]]", new Map([["Dragon Fish.md", "Moved/Dragon Fish.md"]]), owner);
  assert.strictEqual(same.changed, false, "a pure move keeps title links valid");
  const ambiguous = ops.rewriteLinks("[[Dragon Fish]]", moves, () => "Bosses/Dragon Fish.md");
  assert.strictEqual(ambiguous.changed, false, "the link belongs to a different note");
});

test("rename updates every link that points at the note", async () => {
  const root = vault(); const { notes, inbound } = await scanVault(root);
  const r = await ops.rename(root, notes, inbound, "Dragon Fish.md", "Wyrm.md");
  assert.ok(fs.existsSync(path.join(root, "Wyrm.md")) && !fs.existsSync(path.join(root, "Dragon Fish.md")));
  const home = read(root, "Home.md");
  assert.ok(home.includes("[[Wyrm]]") && home.includes("[[Wyrm|the dragon]]") && home.includes("[[Wyrm#Habitat]]"));
  assert.ok(home.includes("[[Bosses/Dragon Fish]]"), "the other note with the same title is untouched");
  assert.ok(read(root, "Bosses/Kraken.md").includes("[[Wyrm]]"));
  assert.ok(r.rewritten.includes("Home.md"));
});

test("moving a folder keeps links working and refuses to overwrite", async () => {
  const root = vault(); const { notes, inbound } = await scanVault(root);
  await ops.rename(root, notes, inbound, "Bosses", "Archive/Bosses");
  assert.ok(fs.existsSync(path.join(root, "Archive/Bosses/Kraken.md")));
  assert.ok(read(root, "Home.md").includes("[[Archive/Bosses/Dragon Fish]]"), "path-form link follows the folder");
  await assert.rejects(ops.rename(root, notes, inbound, "Home.md", "Dragon Fish.md"), /already exists/);
  await assert.rejects(ops.rename(root, notes, inbound, "Archive", "Archive/Inner"), /into itself/);
  await assert.rejects(ops.rename(root, notes, inbound, "Home.md", "../outside.md"), /outside/);
});

test("trash moves into .trash and never collides; mkdir refuses duplicates and escapes", async () => {
  const root = vault();
  const a = await ops.trash(root, "Home.md");
  assert.strictEqual(a, ".trash/Home.md");
  fs.writeFileSync(path.join(root, "Home.md"), "again");
  const b = await ops.trash(root, "Home.md");
  assert.strictEqual(b, ".trash/Home (1).md");
  await assert.rejects(ops.trash(root, "../x"), /outside|no longer/);
  await ops.mkdir(root, "New/Sub");
  await assert.rejects(ops.mkdir(root, "New/Sub"), /already exists/);
  await assert.rejects(ops.mkdir(root, "../escape"), /outside/);
});

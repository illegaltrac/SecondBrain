#!/usr/bin/env node
// SecondBrain CLI. Built to save tokens: ask for the map or for passages, read one section, never whole files first.
//   read:    map | context "question" [--max 2500] | search "words" | outline "Title" | note "Title" [--section "Heading"] [--max 800]
//            backlinks "Title" | recent [n] | stats | status
//   control: write <path> <text|-> | append <path> <text|-> | replace <path> <find> <replace> | open <path>
//            view <notes|dash|brain|chat|settings> | say "text" | commands | command <id> | state
// "-" reads the text from stdin. Name yourself with SB_FROM="Claude" so the app shows who is reading.
// Without the app running, read commands fall back to the vault on disk (SB_VAULT, or the last vault the app opened).
import fs from "fs";
import path from "path";
import { call, defaultVault, NOT_RUNNING } from "./common.mjs";

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf("--" + name); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const FLAG_SECTION = flag("section"), FLAG_MAX = flag("max");
const [cmd, ...rest] = argv;
const arg = rest.join(" ");
const VAULT = defaultVault();
const q = encodeURIComponent;
const fail = (m) => { console.error(m); process.exit(1); };
const show = (d) => console.log(typeof d === "string" ? d : JSON.stringify(d, null, 2));

async function stdinText() { const chunks = []; for await (const c of process.stdin) chunks.push(c); return Buffer.concat(chunks).toString("utf8"); }
const textArg = async (v) => (v === "-" ? stdinText() : v);

function offlineIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(VAULT, ".secondbrain", "index.json"), "utf8")); } catch { fail("SecondBrain is closed and no index exists yet. Open the app once."); }
}
const read = (p) => fs.readFileSync(path.join(VAULT, p), "utf8");
function find(idx, name) {
  const t = name.toLowerCase().replace(/\.md$/i, "");
  return idx.notes.find((n) => n[0].toLowerCase().replace(/\.md$/i, "") === t) || idx.notes.find((n) => n[1].toLowerCase() === t.split("/").pop());
}

async function control(pathname, body, method = "POST") {
  const r = await call(pathname, { method, body, control: true });
  if (!r) fail(NOT_RUNNING);
  if (!r.ok) fail((r.data && r.data.error) || JSON.stringify(r.data));
  show(r.data);
}

(async () => {
  if (!cmd || cmd === "help") { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 9).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); return; }

  // ---- control commands (need the app and the token) ----
  if (cmd === "write") return control("/write", { path: rest[0], text: await textArg(rest.slice(1).join(" ")) });
  if (cmd === "append") return control("/append", { path: rest[0], text: await textArg(rest.slice(1).join(" ")) });
  if (cmd === "replace") return control("/replace", { path: rest[0], find: rest[1], replace: rest[2] ?? "" });
  if (cmd === "open") return control("/open", { path: arg });
  if (cmd === "view") return control("/view", { view: arg });
  if (cmd === "say") return control("/say", { text: await textArg(arg), from: process.env.SB_FROM || "Agent" });
  if (cmd === "commands") return control("/commands", undefined, "GET");
  if (cmd === "command") return control("/command", { id: arg });
  if (cmd === "state") return control("/state", undefined, "GET");

  // ---- read commands: the live app first (token-saving endpoints) ----
  const live = await call("/status");
  if (cmd === "status") { if (live) return show(live.data); const i = offlineIndex(); return show({ app: "closed", notes: i.notes.length, builtAt: new Date(i.builtAt).toISOString() }); }
  if (live) {
    const map = {
      map: "/map", stats: "/stats", outline: `/outline?path=${q(arg)}`,
      search: `/search?q=${q(arg)}&n=12&format=text`,
      context: `/context?q=${q(arg)}&n=6&max_tokens=${FLAG_MAX || 2500}`,
      note: `/note?path=${q(arg)}${FLAG_SECTION ? "&section=" + q(FLAG_SECTION) : ""}${FLAG_MAX ? "&max_tokens=" + FLAG_MAX : ""}`,
      backlinks: `/backlinks?path=${q(arg)}&format=text`, recent: `/recent?n=${q(arg || "20")}`,
    };
    if (map[cmd]) {
      const r = await call(map[cmd]);
      if (r && r.ok) { if (cmd === "recent") for (const h of r.data) console.log(h.path); else show(r.data); return; }
      if (r && !r.ok) fail((r.data && r.data.error) || "request failed");
    }
  }

  // ---- app closed: read straight from disk (less efficient, still works) ----
  const idx = offlineIndex();
  if (cmd === "map") { console.log(`Vault: ${path.basename(VAULT)} | ${idx.notes.length} notes (app closed: open SecondBrain for the full map)`); return; }
  if (cmd === "recent") { idx.notes.slice().sort((a, b) => b[2] - a[2]).slice(0, +(arg || 20)).forEach((n) => console.log(n[0])); return; }
  if (cmd === "note" || cmd === "outline") {
    const n = find(idx, arg); const text = read(n ? n[0] : arg);
    if (cmd === "outline") { text.split(/\r?\n/).forEach((l, i) => { if (/^#{1,6}\s/.test(l)) console.log(`line ${i + 1}: ${l}`); }); return; }
    console.log(FLAG_MAX ? text.slice(0, Number(FLAG_MAX) * 4) : text); return;
  }
  if (cmd === "backlinks") { const n = find(idx, arg); if (!n) return; const i = idx.notes.indexOf(n); idx.edges.filter((e) => e[1] === i).forEach((e) => console.log(idx.notes[e[0]][0])); return; }
  if (cmd === "search" || cmd === "context") {
    const terms = arg.toLowerCase().split(/\s+/).filter((t) => t.length > 2), hits = [];
    for (const n of idx.notes) {
      let text = ""; try { text = read(n[0]).toLowerCase(); } catch { continue; }
      let score = 0, ok = false;
      for (const t of terms) { const inT = n[1].toLowerCase().includes(t), i = text.indexOf(t); if (inT || i >= 0) { ok = true; score += (inT ? 50 : 0) + (i >= 0 ? 10 : 0); } }
      if (ok) hits.push([score, n[0], text]);
    }
    hits.sort((a, b) => b[0] - a[0]);
    if (cmd === "search") hits.slice(0, 12).forEach((h) => { const i = Math.max(0, h[2].indexOf(terms[0])); console.log(`${h[1]} | ${h[2].slice(Math.max(0, i - 40), i + 80).replace(/\s+/g, " ")}`); });
    else hits.slice(0, 5).forEach((h) => { const i = Math.max(0, h[2].indexOf(terms[0])); console.log(`### ${h[1]}\n${read(h[1]).slice(Math.max(0, i - 300), i + 600)}\n`); });
    return;
  }
  fail("unknown command: " + cmd + " (run with no arguments for help)");
})();

"use strict";
// Vault scanning. Fast on huge folders: one readdir per folder (no per-file stat), and folders that held no notes at all
// are remembered and skipped on later scans. Only a lowercase byte copy of each note is kept for search, never the text.
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");

const SKIP_DIRS = new Set(["node_modules", ".git", ".obsidian", ".trash", "__pycache__", ".secondbrain"]);
const NOTE_RE = /\.(md|markdown)$/i;
const WIKILINK = /!?\[\[([^\]\|#\n]+)(?:#[^\]\|\n]*)?(?:\|[^\]\n]*)?\]\]/g;
const MAX_TEXT = 400000;   // read limit for links and tags
const LC_MAX = 48000;      // search copy kept in memory per note (enough for ranking and snippets, keeps RAM low)

function loadEmptyDirs(cacheFile, root) {
  try { const j = JSON.parse(fs.readFileSync(cacheFile, "utf8")); return j.root === root ? new Set(j.dirs) : new Set(); } catch { return new Set(); }
}

/** List note files under root. Returns relative paths with forward slashes. */
async function crawl(root, { onProgress, full = false, cacheFile, skipFiles = new Set(["_index.md"]), exclude = [] } = {}) {
  const ex = exclude.map((s) => String(s).replace(/^\/+|\/+$/g, "")).filter(Boolean);
  const excluded = (r) => ex.some((e) => r === e || r.startsWith(e + "/"));
  const skipEmpty = full || !cacheFile ? new Set() : loadEmptyDirs(cacheFile, root);
  const out = [];
  const info = new Map();
  let seen = 0;
  const stack = [""];
  while (stack.length) {
    const rel = stack.pop();
    let ents;
    try { ents = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    const me = { files: 0, md: 0, parent: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "" };
    info.set(rel, me);
    for (const e of ents) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !skipEmpty.has(r) && !excluded(r)) stack.push(r); }
      else {
        seen++; me.files++;
        if (NOTE_RE.test(e.name) && !skipFiles.has(e.name.toLowerCase())) { out.push(r); me.md++; }
      }
    }
    if (onProgress && seen % 5000 < ents.length) onProgress({ phase: "listing", files: seen, notes: out.length, skipped: skipEmpty.size });
  }
  if (cacheFile && (full || !skipEmpty.size)) {
    const tot = new Map();
    const dirs = [...info.keys()].sort((a, b) => b.split("/").length - a.split("/").length);
    for (const d of dirs) {
      const m = info.get(d); const t = tot.get(d) || { files: 0, md: 0 }; t.files += m.files; t.md += m.md; tot.set(d, t);
      if (d) { const p = tot.get(m.parent) || { files: 0, md: 0 }; p.files += t.files; p.md += t.md; tot.set(m.parent, p); }
    }
    const heavyEmpty = (d) => tot.get(d).md === 0 && tot.get(d).files >= 150;
    const empty = dirs.filter((d) => d && heavyEmpty(d) && !dirs.some((o) => o && o !== d && d.startsWith(o + "/") && heavyEmpty(o)));
    try { fs.writeFileSync(cacheFile, JSON.stringify({ root, dirs: empty, at: Date.now() })); } catch { /* read-only app data */ }
  }
  return out;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

/** #tags in the body and `tags:` in frontmatter (inline list or YAML list). */
function extractTags(text) {
  const tags = new Set();
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (fm) {
    const inline = /^tags:[ \t]*(.*)$/m.exec(fm[1]);
    if (inline && inline[1]) inline[1].replace(/[\[\]"']/g, "").split(/[,\s]+/).filter(Boolean).forEach((t) => tags.add(t.replace(/^#/, "")));
    const list = /^tags:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)/m.exec(fm[1]);
    if (list) list[1].split(/\r?\n/).forEach((l) => { const t = l.replace(/^\s*-\s*/, "").trim(); if (t) tags.add(t.replace(/^#/, "")); });
  }
  const re = /(?:^|\s)#([A-Za-z][\w\/-]{0,40})(?=\s|$|[.,;:!?)])/g;
  let m, c = 0;
  while ((m = re.exec(text)) && c++ < 40) tags.add(m[1]);
  return [...tags].slice(0, 12);
}

/** Resolve [[wikilinks]] to note paths. Returns { links: {src:{dst:count}}, inbound: Map(dst -> [src]) }. */
function resolveLinks(entries) {
  const byTitle = new Map(), byPath = new Map();
  for (const n of entries) {
    const lt = n.title.toLowerCase();
    if (!byTitle.has(lt)) byTitle.set(lt, n.path);
    byPath.set(n.path.replace(NOTE_RE, "").toLowerCase(), n.path);
  }
  const links = {}, inbound = new Map();
  for (const n of entries) {
    const out = {};
    WIKILINK.lastIndex = 0;
    let m;
    while ((m = WIKILINK.exec(n.text || ""))) {
      if (m[0].startsWith("!")) continue;
      const t = m[1].trim().toLowerCase().replace(NOTE_RE, "");
      const dst = byPath.get(t) || byTitle.get(t.split("/").pop());
      if (dst && dst !== n.path) out[dst] = (out[dst] || 0) + 1;
    }
    const ks = Object.keys(out);
    if (ks.length) { links[n.path] = out; for (const d of ks) { if (!inbound.has(d)) inbound.set(d, []); inbound.get(d).push(n.path); } }
  }
  return { links, inbound };
}

/** Full scan: returns { notes (with lc buffers), links, inbound }. */
async function scanVault(root, opts = {}) {
  const files = await crawl(root, opts);
  opts.onProgress && opts.onProgress({ phase: "reading", files: files.length, notes: 0 });
  const entries = new Array(files.length);
  let done = 0;
  await pool(files, 48, async (rel, k) => {
    let st = null, text = "";
    try { st = await fsp.stat(path.join(root, rel)); if (st.size < 4000000) text = (await fsp.readFile(path.join(root, rel), "utf8")).slice(0, MAX_TEXT); } catch { /* unreadable */ }
    entries[k] = { path: rel, title: path.basename(rel).replace(NOTE_RE, ""), mtime: st ? st.mtimeMs : 0, size: st ? st.size : 0, text, words: (text.match(/\S+/g) || []).length, tags: extractTags(text) };
    if (opts.onProgress && ++done % 500 === 0) opts.onProgress({ phase: "reading", files: files.length, notes: done });
  });
  const list = entries.filter(Boolean);
  const { links, inbound } = resolveLinks(list);
  const notes = list.map((e) => { const { text, ...rest } = e; return { ...rest, lc: Buffer.from(text.slice(0, LC_MAX).toLowerCase(), "utf8") }; });
  return { notes, links, inbound };
}

module.exports = { crawl, scanVault, resolveLinks, extractTags, NOTE_RE, WIKILINK, MAX_TEXT, LC_MAX, SKIP_DIRS };

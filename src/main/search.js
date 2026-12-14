"use strict";
// Ranked search over the in-memory index. Works on the lowercase byte copies, so no note text is kept in memory.
const fs = require("fs");
const path = require("path");
const { NOTE_RE, WIKILINK } = require("./indexer");

const STOP = new Set("the a an and or of to in on for with is are was were what which who how why when where do does did can could should would about this that these those from into it its my our your me we you i be been has have had not no yes tell show give list find please note notes vault".split(" "));

function snippetFor(root, note, term) {
  try {
    const text = fs.readFileSync(path.join(root, note.path), "utf8");
    const i = text.toLowerCase().indexOf(term);
    if (i < 0) return text.slice(0, 160).replace(/\s+/g, " ");
    return text.slice(Math.max(0, i - 60), i + 140).replace(/\s+/g, " ");
  } catch { return ""; }
}

/** Every word must match (title, path or body). Title hits weigh most. */
function search(notes, root, q, limit = 60) {
  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const bufs = terms.map((t) => Buffer.from(t, "utf8"));
  const hits = [];
  for (const n of notes) {
    const lt = n.title.toLowerCase(), lp = n.path.toLowerCase();
    let score = 0, ok = true;
    for (let k = 0; k < terms.length; k++) {
      const inTitle = lt.includes(terms[k]), inPath = lp.includes(terms[k]), idx = n.lc.indexOf(bufs[k]);
      if (!inTitle && !inPath && idx < 0) { ok = false; break; }
      score += (inTitle ? 50 : 0) + (inPath ? 8 : 0) + (idx >= 0 ? 10 + Math.max(0, 6 - Math.log10(1 + idx)) : 0);
    }
    if (ok) hits.push({ path: n.path, title: n.title, mtime: n.mtime, score: score + Math.min(5, n.mtime / 3e12) });
  }
  hits.sort((a, b) => b.score - a.score);
  const top = hits.slice(0, limit);
  if (root) top.slice(0, 14).forEach((h) => { h.snip = snippetFor(root, notes.find((n) => n.path === h.path), terms[0]); });
  return top;
}

/** For questions: ignore filler words and rank by how many keywords match. */
function searchRelaxed(notes, q, limit = 6) {
  const terms = [...new Set(String(q).toLowerCase().split(/[^a-z0-9_\-.]+/).filter((t) => t.length > 2 && !STOP.has(t)))].slice(0, 10);
  if (!terms.length) return [];
  const bufs = terms.map((t) => Buffer.from(t, "utf8"));
  const hits = [];
  for (const n of notes) {
    const lt = n.title.toLowerCase(), lp = n.path.toLowerCase();
    let score = 0, matched = 0;
    for (let k = 0; k < terms.length; k++) {
      const inTitle = lt.includes(terms[k]), inPath = lp.includes(terms[k]), idx = n.lc.indexOf(bufs[k]);
      if (inTitle || inPath || idx >= 0) { matched++; score += (inTitle ? 6 : 0) + (inPath ? 2 : 0) + (idx >= 0 ? 3 : 0); }
    }
    if (matched) hits.push({ path: n.path, score: score * (0.4 + matched / terms.length) + Math.min(3, n.mtime / 6e12) });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

function backlinks(inbound, root, rel) {
  const src = inbound.get(rel) || [];
  const base = rel.replace(NOTE_RE, "").toLowerCase(), title = path.basename(base);
  return src.slice(0, 80).map((p, i) => {
    let ctx = "";
    if (i < 25) {
      try {
        const text = fs.readFileSync(path.join(root, p), "utf8");
        WIKILINK.lastIndex = 0;
        let m;
        while ((m = WIKILINK.exec(text))) {
          const t = m[1].trim().toLowerCase().replace(NOTE_RE, "");
          if (!m[0].startsWith("!") && (t === base || t.split("/").pop() === title)) { ctx = text.slice(Math.max(0, m.index - 60), m.index + 130).replace(/\s+/g, " "); break; }
        }
      } catch { /* ignore */ }
    }
    return { path: p, title: path.basename(p).replace(NOTE_RE, ""), ctx };
  });
}

function resolveNote(notes, name) {
  const t = String(name).trim().toLowerCase().replace(NOTE_RE, "").split("\\").join("/");
  return notes.find((n) => n.path.toLowerCase().replace(NOTE_RE, "") === t) || notes.find((n) => n.title.toLowerCase() === t.split("/").pop()) || null;
}

const est = (s) => Math.ceil(String(s).length / 4);

/** Headings with line numbers and the approximate token size of each section. */
function outlineOf(text) {
  const lines = text.split(/\r?\n/), heads = [];
  lines.forEach((l, i) => { const m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l); if (m) heads.push({ level: m[1].length, title: m[2], line: i + 1 }); });
  heads.forEach((h, k) => { const end = k + 1 < heads.length ? heads[k + 1].line - 1 : lines.length; h.tokens = est(lines.slice(h.line - 1, end).join("\n")); });
  return heads;
}

/** One section by heading text (case-insensitive, prefix ok): from its heading to the next heading of the same or higher level. */
function sectionOf(text, name) {
  const lines = text.split(/\r?\n/), want = String(name).trim().toLowerCase();
  const heads = outlineOf(text);
  const h = heads.find((x) => x.title.toLowerCase() === want) || heads.find((x) => x.title.toLowerCase().startsWith(want)) || heads.find((x) => x.title.toLowerCase().includes(want));
  if (!h) return null;
  const next = heads.find((x) => x.line > h.line && x.level <= h.level);
  return lines.slice(h.line - 1, next ? next.line - 1 : lines.length).join("\n");
}

/** The parts of a note that matter for these terms: short windows around matches (merged), instead of the whole file. */
function passages(text, terms, maxChars = 900, win = 260) {
  const lower = text.toLowerCase(), spots = [];
  for (const t of terms) { let from = 0, c = 0, i; while ((i = lower.indexOf(t, from)) >= 0 && c++ < 3) { spots.push(i); from = i + t.length; } }
  spots.sort((a, b) => a - b);
  const ranges = [];
  for (const s of spots) { const a = Math.max(0, s - win), b = Math.min(text.length, s + win); if (ranges.length && a <= ranges[ranges.length - 1][1]) ranges[ranges.length - 1][1] = b; else ranges.push([a, b]); }
  let out = "", used = 0;
  for (const [a, b] of ranges) { if (used >= maxChars) break; const piece = text.slice(a, Math.min(b, a + (maxChars - used))).trim(); out += (a > 0 ? "... " : "") + piece + (b < text.length ? " ..." : "") + "\n"; used += piece.length; }
  return out.trim();
}

const termsOf = (q) => [...new Set(String(q).toLowerCase().split(/[^a-z0-9_\-.]+/).filter((t) => t.length > 2 && !STOP.has(t)))].slice(0, 10);

/**
 * Best notes for a question, as compact passages within a token budget.
 * opts: { maxTokens (default 2500), seen: Map(path -> mtime) to skip notes this agent already received unchanged }
 * Returns { text, paths, served, naive } where naive is what opening those notes whole would have cost.
 */
function contextBlock(notes, root, q, n = 6, extra, opts = {}) {
  const budget = (opts.maxTokens || 2500) * 4, terms = termsOf(q);
  const parts = [], paths = [], seenNow = new Set();
  let used = 0, naive = 0;
  const add = (p, forceFull) => {
    if (seenNow.has(p)) return;
    seenNow.add(p);
    const note = notes.find((x) => x.path === p);
    if (opts.seen && note && opts.seen.get(p) === note.mtime) { parts.push(`### ${p}\n(already sent this session, unchanged)`); paths.push(p); return; }
    let text = ""; try { text = fs.readFileSync(path.join(root, p), "utf8"); } catch { return; }
    naive += est(text);
    const left = budget - used; if (left < 300) return;
    const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || (note ? note.title : p);
    const body = forceFull && text.length < 1800 ? text : (passages(text, terms, Math.min(900, left - 80)) || text.slice(0, 400));
    const block = `### ${p}  [${title}; full note ~${est(text)} tokens]\n${body}`;
    parts.push(block); paths.push(p); used += block.length;
    if (opts.seen && note) opts.seen.set(p, note.mtime);
  };
  if (extra) add(extra, true);
  searchRelaxed(notes, q, n).forEach((h) => add(h.path));
  const text = parts.join("\n\n");
  return { text, paths, served: est(text), naive };
}

/** One-screen overview of the vault (about 500 tokens) so an agent never has to list folders or open index notes. */
function vaultMap(notes, links, inbound, name) {
  const top = new Map();
  for (const n of notes) { const k = n.path.includes("/") ? n.path.split("/")[0] : "(root)"; top.set(k, (top.get(k) || 0) + 1); }
  const folders = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, c]) => `${k} (${c})`).join(", ");
  const hubs = notes.map((n) => [n, (inbound.get(n.path) || []).length]).sort((a, b) => b[1] - a[1]).slice(0, 10).filter((x) => x[1] > 0);
  const recent = [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, 8);
  const tags = new Map();
  for (const n of notes) for (const t of n.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  const topTags = [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, c]) => `#${t}(${c})`).join(" ");
  const nl = Object.values(links).reduce((a, o) => a + Object.keys(o).length, 0);
  const text = [`Vault: ${name} | ${notes.length} notes | ${nl} links`, `Folders: ${folders}`, `Most linked: ${hubs.map(([n, c]) => `${n.title} [${c}] (${n.path})`).join("; ")}`, `Recently edited: ${recent.map((n) => `${n.path} (${new Date(n.mtime).toISOString().slice(0, 10)})`).join("; ")}`, topTags ? `Tags: ${topTags}` : "", "Next: get_context(question) for passages, outline(path) then read_note(path, section) for one part. Do not open whole files first."].filter(Boolean).join("\n");
  const naive = hubs.concat(recent.map((n) => [n])).reduce((a, [n]) => a + Math.ceil((n.size || 0) / 4), 0);
  return { text, naive };
}

module.exports = { search, searchRelaxed, backlinks, resolveNote, contextBlock, snippetFor, outlineOf, sectionOf, passages, vaultMap, estTokens: est, termsOf, STOP };

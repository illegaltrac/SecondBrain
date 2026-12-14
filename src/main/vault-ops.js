"use strict";
// File operations that keep the vault consistent: rename or move a note or folder and rewrite every [[link]] that pointed
// at it, delete into <vault>/.trash, create folders. No Electron imports, unit tested.
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { NOTE_RE } = require("./indexer");

const norm = (p) => String(p).split("\\").join("/").replace(/^\/+|\/+$/g, "");
const noExt = (p) => p.replace(NOTE_RE, "");
const LINK = /(!?\[\[)([^\]\|#\n]+)((?:#[^\]\|\n]*)?(?:\|[^\]\n]*)?\]\])/g;

/**
 * Rewrite links in `text` that point at a moved note. moves: Map(oldPath -> newPath). owner(title) = path that a bare
 * [[Title]] currently resolves to (first note with that title), so ambiguous titles are never rewritten wrongly.
 */
function rewriteLinks(text, moves, owner) {
  let changed = false;
  const byNoExt = new Map();
  for (const [from, to] of moves) byNoExt.set(noExt(from).toLowerCase(), [from, to]);
  const out = text.replace(LINK, (m, open, target, rest) => {
    const t = noExt(target.trim()).toLowerCase();
    let hit = t.includes("/") ? byNoExt.get(t) : undefined;   // path-form link: [[Folder/Note]]
    let pathForm = !!hit;
    if (!hit && !t.includes("/")) {                 // title-form link: [[Note]]
      const o = owner(t);
      if (o && moves.has(o)) { hit = [o, moves.get(o)]; pathForm = false; }
    }
    if (!hit) return m;
    const newNo = noExt(hit[1]);
    const repl = pathForm ? newNo : path.basename(newNo);
    if (repl.toLowerCase() === target.trim().toLowerCase()) return m;
    changed = true;
    return open + repl + rest;
  });
  return { text: out, changed };
}

function ownerMap(notes) {
  const m = new Map();
  for (const n of notes) { const t = n.title.toLowerCase(); if (!m.has(t)) m.set(t, n.path); }
  return m;
}

/** Rename or move a note or a folder. Returns { moved: [[from,to]...], rewritten: [paths] }. Refuses to overwrite. */
async function rename(root, notes, inbound, from, to) {
  from = norm(from); to = norm(to);
  if (!from || !to || from === to) throw new Error("Nothing to rename.");
  const absFrom = path.resolve(root, from), absTo = path.resolve(root, to);
  for (const a of [absFrom, absTo]) if (a !== path.resolve(root) && !a.startsWith(path.resolve(root) + path.sep)) throw new Error("path outside the vault");
  if (!fs.existsSync(absFrom)) throw new Error("That file no longer exists.");
  if (fs.existsSync(absTo)) throw new Error("Something named that already exists there.");
  if (absTo.startsWith(absFrom + path.sep)) throw new Error("Cannot move a folder into itself.");
  const isDir = fs.statSync(absFrom).isDirectory();
  // work out which notes move (before touching the disk)
  const moves = new Map();
  if (isDir) { for (const n of notes) if (n.path.startsWith(from + "/")) moves.set(n.path, to + n.path.slice(from.length)); }
  else if (NOTE_RE.test(from)) moves.set(from, NOTE_RE.test(to) ? to : to + from.match(NOTE_RE)[0]);
  const owner = ownerMap(notes);
  await fsp.mkdir(path.dirname(absTo), { recursive: true });
  await fsp.rename(absFrom, absTo);
  // notes that link to a moved note, plus the moved notes themselves (they may link to each other)
  const sources = new Set();
  for (const [f] of moves) { for (const s of inbound.get(f) || []) sources.add(s); sources.add(f); }
  const rewritten = [];
  for (const s of sources) {
    const cur = moves.get(s) || s;
    let text;
    try { text = await fsp.readFile(path.resolve(root, cur), "utf8"); } catch { continue; }
    const r = rewriteLinks(text, moves, (t) => owner.get(t));
    if (r.changed) { await fsp.writeFile(path.resolve(root, cur), r.text, "utf8"); rewritten.push(cur); }
  }
  return { moved: [...moves.entries()], rewritten, isDir };
}

/** Move a file or folder into <vault>/.trash (recoverable). Returns the trash path. */
async function trash(root, rel) {
  rel = norm(rel);
  const abs = path.resolve(root, rel);
  if (abs === path.resolve(root) || !abs.startsWith(path.resolve(root) + path.sep)) throw new Error("path outside the vault");
  if (!fs.existsSync(abs)) throw new Error("That file no longer exists.");
  const dir = path.join(root, ".trash");
  await fsp.mkdir(dir, { recursive: true });
  let name = path.basename(abs), dest = path.join(dir, name), n = 1;
  while (fs.existsSync(dest)) dest = path.join(dir, `${path.basename(name, path.extname(name))} (${n++})${path.extname(name)}`);
  await fsp.rename(abs, dest);
  return path.relative(root, dest).split(path.sep).join("/");
}

async function mkdir(root, rel) {
  rel = norm(rel);
  const abs = path.resolve(root, rel);
  if (!rel || !abs.startsWith(path.resolve(root) + path.sep)) throw new Error("path outside the vault");
  if (fs.existsSync(abs)) throw new Error("A folder with that name already exists.");
  await fsp.mkdir(abs, { recursive: true });
  return rel;
}

module.exports = { rewriteLinks, rename, trash, mkdir, ownerMap };

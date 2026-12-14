import { marked } from "marked";
// The 3D view, dashboard and graph code are loaded on first use (keeps startup memory low).
const lazy = { brain: null, dash: null, graph: null, editor: null, home: null };
const loadHome = () => (lazy.home ||= import("./ui/home"));
const loadEditor = () => (lazy.editor ||= import("./ui/editor"));
const loadBrain = () => (lazy.brain ||= import("./ui/brainui"));
const loadDash = () => (lazy.dash ||= import("./ui/dashboard"));
const loadGraph = () => (lazy.graph ||= import("./ui/graphdata"));
import { createHost, registry, emitter } from "./plugin-host";

const sb = window.sb;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NOTE = /\.(md|markdown)$/i;
const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

const S = { sid: "", sessions: [], vault: null, recs: [], links: {}, tabs: [], active: -1, mode: "read", view: "notes", recent: store("sb-recent", []), brain: null, dash: null, graph: null, saveT: 0, busy: false, info: { version: "", apiPort: 48620, recent: [] }, statusParts: {} };
marked.setOptions({ gfm: true, breaks: false });

// ---------- registries the plugin API plugs into ----------
const events = emitter();
const commands = registry();
const views = registry(() => renderPluginRail());
const chatProviders = registry(() => fillProviders());
const mdProcessors = new Set();

const core = {
  sb, events, commands, views, chatProviders,
  appVersion: "", vaultName: () => (S.vault ? S.vault.name : ""),
  notes: () => S.recs, links: () => S.links, activePath: () => (S.tabs[S.active] && !S.tabs[S.active].img && !S.tabs[S.active].blank ? S.tabs[S.active].path : null),
  openPath: (p) => openPath(p),
  markdown: { add: (fn) => { mdProcessors.add(fn); return () => mdProcessors.delete(fn); } },
  statusRight: (id, text) => { if (text) S.statusParts[id] = text; else delete S.statusParts[id]; drawStatusRight(); },
  toast,
};
const host = createHost(core);
window.__sb = S;

function toast(text, ms = 3200) {
  const d = document.createElement("div"); d.className = "toast"; d.textContent = text; $("#toasts").append(d);
  setTimeout(() => d.classList.add("out"), ms - 300); setTimeout(() => d.remove(), ms);
}
function drawStatusRight() { $("#st-right").textContent = [...Object.values(S.statusParts), `API :${S.info.apiPort}`].join("   "); }

// ---------- vault + index ----------
sb.on("vault:opened", (v) => {
  S.restored = false;
  S.vault = v; S.recs = []; S.links = {}; S.graph = null; S.tabs = []; S.active = -1;
  $("#vname").textContent = v.name; document.title = "SecondBrain - " + v.name;
  $("#tree").innerHTML = ""; loadDir("", $("#tree")); renderTabs(); showDoc();
});
let progT = 0;
const progress = (frac) => { const el = $("#progress"); if (!el) return; el.classList.add("on"); el.firstElementChild.style.width = Math.round(Math.max(0.04, Math.min(1, frac)) * 100) + "%"; };
const progressOff = () => { clearTimeout(progT); progT = 0; const el = $("#progress"); if (el) { el.classList.remove("on"); } };
sb.on("index:progress", (p) => {
  const el = $("#st-left");
  if (p.phase === "listing") el.textContent = `Scanning ${p.files.toLocaleString()} files, ${p.notes.toLocaleString()} notes${p.skipped ? " (" + p.skipped + " note-free folders skipped)" : ""}...`;
  else if (p.phase === "reading") el.textContent = `Reading notes ${p.notes.toLocaleString()} / ${p.files.toLocaleString()}...`;
  else if (p.phase === "error") { el.textContent = "Index error: " + p.error; progressOff(); return; }
  // the bar only appears if a scan takes a noticeable time, and shows real progress (no sliding animation)
  if (!progT) progT = setTimeout(() => { progT = -1; }, 700);
  if (progT === -1) progress(p.phase === "reading" && p.files ? 0.35 + 0.65 * (p.notes / p.files) : 0.25);
});
function onIndexDone(d) {
  progressOff();
  S.recs = d.recs; S.links = d.links; S.graph = null;
  const nl = Object.values(d.links).reduce((a, o) => a + Object.keys(o).length, 0);
  $("#st-left").textContent = d.cached ? `${d.recs.length.toLocaleString()} notes (from last time, refreshing...)` : `${d.recs.length.toLocaleString()} notes, ${nl.toLocaleString()} links, indexed in ${(d.ms / 1000).toFixed(1)}s`;
  drawStatusRight(); renderWelcome(); if (S.active >= 0) refreshRight();
  if (!S.restored && SET.restoreTabs) { S.restored = true; const sv = store("sb-tabs", null); if (sv && S.vault && sv.vault === S.vault.dir && sv.paths) (async () => { for (const p of sv.paths) if (S.recs.some((r) => r.path === p)) await openPath(p); if (sv.active && S.tabs.some((t) => t.path === sv.active)) { S.active = S.tabs.findIndex((t) => t.path === sv.active); showDoc(); } setView(SET.startView); })(); }
  if (S.view === "dash") openDash(); else if (HUB_VIEWS.has(S.view) && S.view !== "dash") openBrain(); if (S.view === "home") openHome(); else if (S.view === "universe") openUniverse();
  events.emit("index", { notes: d.recs.length, links: nl });
}
sb.on("index:done", onIndexDone);
$("#vname").onclick = () => sb.vaultPick();
$("#reindex").onclick = (e) => { $("#st-left").textContent = e.shiftKey ? "Full re-scan..." : "Re-scanning..."; sb.indexStart(!!e.shiftKey); };
$("#reindex").title = "Re-scan the vault (Shift-click = full scan)";

// ---------- views (rail) ----------
document.querySelectorAll(".rb").forEach((b) => (b.onclick = () => setView(b.dataset.v)));
function renderPluginRail() {
  const rail = $("#plugin-rail"); if (!rail) return; rail.innerHTML = "";
  for (const v of views.all()) {
    const b = document.createElement("button"); b.className = "rb" + (S.view === "pv:" + v.id ? " on" : ""); b.dataset.v = "pv:" + v.id; b.title = v.title + " (" + v.plugin + ")";
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${esc(v.icon || "M4 4h16v16H4z")}"/></svg><span>${esc(v.title)}</span>`;
    b.onclick = () => setView("pv:" + v.id); rail.append(b);
  }
  if (S.view.startsWith("pv:") && !views.get(S.view.slice(3))) setView("notes");
}
let pvDispose = null;
function leavePluginView() { if (pvDispose) { try { pvDispose(); } catch { /* ignore */ } pvDispose = null; } $("#v-plugin-host").innerHTML = ""; }
function setView(v) {
  if (v === "search") { setView("notes"); showPanel("search"); return; }
  flush();
  if (HUB_VIEWS.has(S.view) && !HUB_VIEWS.has(v)) closeBrain();
  if (S.view === "dash" && v !== "dash") { $("#v-dash").innerHTML = ""; S.dash = null; }
  if (S.view === "home" && v !== "home") closeHome();
  if (HUB_PANES.has(S.view) && v !== S.view) closePane();
  if (S.view === "universe" && v !== "universe") closeUniverse();
  if (S.view.startsWith("pv:") && v !== S.view) leavePluginView();
  S.view = v;
  if (v === "plugins") { setView("settings"); renderSettings("plugins"); return; }
  const kind = v.startsWith("pv:") ? "plugin-host" : HUB_PANES.has(v) ? "hub" : v;
  $("#app").className = ($("#app").classList.contains("noright") ? "noright " : "") + "view-" + (kind === "plugin-host" ? "settings" : kind);
  document.querySelectorAll(".rb").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  document.querySelectorAll(".view").forEach((x) => x.classList.toggle("on", x.id === "v-" + kind));
  if (v === "dash") openDash();
  if (v === "home") openHome();
  if (HUB_PANES.has(v)) openPane(v);
  if (v === "universe") openUniverse();
  if (HUB_VIEWS.has(v)) { $("#v-brain").classList.add("on"); if (!S.brain) openBrain(); }
  if (v === "chat") { renderChat(); setTimeout(() => $("#chat-in").focus(), 50); }
  if (v === "settings") renderSettings();
  if (v.startsWith("pv:")) { const pv = views.get(v.slice(3)); const el = $("#v-plugin-host"); el.innerHTML = ""; try { pvDispose = pv.mount(el) || null; } catch (e) { el.textContent = "Plugin view failed: " + e; } }
  drawHubBar(v);
  events.emit("view", { view: v });
}

// ---------- file tree (lazy) ----------
S.expanded = new Set(store("sb-expanded", []));
const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
async function loadDir(rel, hostEl) {
  let r;
  try { r = await sb.list(rel); } catch (e) { hostEl.innerHTML = `<div class="more">${esc(e)}</div>`; return; }
  hostEl.innerHTML = "";
  for (const d of r.dirs) {
    const dpath = (rel ? rel + "/" : "") + d;
    const wrap = document.createElement("div"), n = document.createElement("div");
    n.className = "node dir"; n.innerHTML = `<span class="ic">&#9656;</span><span>${esc(d)}</span>`;
    if (!rel) { let h = 7; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) >>> 0; const cnt = S.recs.reduce((a, r) => a + (r.path.startsWith(d + "/") ? 1 : 0), 0); n.insertAdjacentHTML("afterbegin", `<i class="cdot" style="--c:hsl(${(h * 47) % 360} 78% 62%)"></i>`); if (cnt) n.insertAdjacentHTML("beforeend", `<em class="ccount">${cnt.toLocaleString()}</em>`); }
    const kids = document.createElement("div"); kids.className = "kids"; kids.hidden = true;
    let loaded = false;
    const open = async (on) => { kids.hidden = !on; n.querySelector(".ic").innerHTML = on ? "&#9662;" : "&#9656;"; if (on) S.expanded.add(dpath); else S.expanded.delete(dpath); keep("sb-expanded", [...S.expanded].slice(-400)); if (on && !loaded) { loaded = true; await loadDir(dpath, kids); } };
    n.onclick = () => open(kids.hidden);
    n.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); showMenu(e.clientX, e.clientY, [
      { label: "New note here", run: () => opNewNote(dpath) }, { label: "New folder", run: () => opNewFolder(dpath) }, "-",
      { label: "Rename...", run: () => opRename(dpath, true) }, { label: "Reveal in folder", run: () => sb.reveal(dpath) }, "-",
      { label: "Move to trash", danger: true, run: () => opDelete(dpath) }]); };
    wrap.append(n, kids); hostEl.append(wrap);
    if (S.expanded.has(dpath)) open(true);
  }
  for (const f of r.files) {
    const p = (rel ? rel + "/" : "") + f, n = document.createElement("div");
    n.className = "node file"; n.dataset.path = p;
    n.innerHTML = `<span class="ic">${NOTE.test(f) ? "&#9679;" : IMG.test(f) ? "&#9638;" : "&#9675;"}</span><span>${esc(f.replace(NOTE, ""))}</span>`;
    n.onclick = () => openPath(p);
    n.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); showMenu(e.clientX, e.clientY, [
      { label: "Open", run: () => openPath(p) }, NOTE.test(f) ? { label: "Rename...", run: () => opRename(p, false) } : null,
      { label: "Copy [[link]]", run: () => { navigator.clipboard.writeText("[[" + f.replace(NOTE, "") + "]]"); toast("Link copied"); } },
      { label: "Reveal in folder", run: () => sb.reveal(p) }, "-", { label: "Move to trash", danger: true, run: () => opDelete(p) }].filter(Boolean)); };
    hostEl.append(n);
  }
  if (r.hidden) { const m = document.createElement("div"); m.className = "more"; m.textContent = `... ${r.hidden.toLocaleString()} more files (use Search or Ctrl+O)`; hostEl.append(m); }
}

// ---------- file operations ----------
function askText({ title, value = "", placeholder = "", ok = "OK", help = "" }) {
  return new Promise((resolve) => {
    const dlg = $("#dlg"), input = $("#dlg-in");
    $("#dlg-title").textContent = title; $("#dlg-help").textContent = help; input.value = value; input.placeholder = placeholder; $("#dlg-ok").textContent = ok;
    dlg.hidden = false; input.focus(); input.select();
    const done = (v) => { dlg.hidden = true; $("#dlg-ok").onclick = $("#dlg-cancel").onclick = input.onkeydown = null; resolve(v); };
    $("#dlg-ok").onclick = () => done(input.value.trim() || null);
    $("#dlg-cancel").onclick = () => done(null);
    input.onkeydown = (e) => { if (e.key === "Enter") done(input.value.trim() || null); else if (e.key === "Escape") done(null); };
  });
}
function showMenu(x, y, items) {
  const m = $("#ctx"); m.innerHTML = "";
  for (const it of items) {
    if (it === "-") { const s = document.createElement("div"); s.className = "ctx-sep"; m.append(s); continue; }
    const b = document.createElement("button"); b.className = "ctx-i" + (it.danger ? " danger" : ""); b.textContent = it.label; b.onclick = () => { hideMenu(); it.run(); }; m.append(b);
  }
  m.hidden = false;
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(x, innerWidth - w - 8) + "px"; m.style.top = Math.min(y, innerHeight - h - 8) + "px";
}
function hideMenu() { $("#ctx").hidden = true; }
document.addEventListener("click", hideMenu); window.addEventListener("blur", hideMenu); window.addEventListener("resize", hideMenu);
$("#panel-files").addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ label: "New note", run: () => opNewNote("") }, { label: "New folder", run: () => opNewFolder("") }]); });
async function refreshTree() { const t = $("#tree"); t.innerHTML = ""; await loadDir("", t); renderTabs(); }
function remapTabs(moved) {
  const mp = new Map(moved);
  for (const t of S.tabs) { const n = mp.get(t.path); if (n) t.path = n; }
  S.recent = S.recent.map((p) => mp.get(p) || p); keep("sb-recent", S.recent); renderRecent();
  renderTabs(); $("#crumb").textContent = S.tabs[S.active] ? S.tabs[S.active].path : "";
}
async function opRename(p, isDir) {
  const base = p.split("/").pop(), shown = isDir ? base : base.replace(NOTE, "");
  const name = await askText({ title: isDir ? "Rename folder" : "Rename note", value: shown, ok: "Rename", help: isDir ? "" : "Links to this note are updated." });
  if (!name || name === shown) return;
  const to = (dirOf(p) ? dirOf(p) + "/" : "") + name.replace(/[\\:*?"<>|]/g, "") + (isDir ? "" : (base.match(NOTE) || [".md"])[0]);
  flush();
  const r = await sb.fsops.rename(p, to);
  if (!r.ok) return toast(r.error, 5000);
  remapTabs(r.moved); await refreshTree();
  toast(r.rewritten.length ? `Renamed. Updated links in ${r.rewritten.length} note${r.rewritten.length === 1 ? "" : "s"}.` : "Renamed.");
}
async function opDelete(p) {
  if (!confirm(`Move "${p.split("/").pop()}" to the vault's .trash folder? You can restore it from there.`)) return;
  flush();
  const r = await sb.fsops.trash(p);
  if (!r.ok) return toast(r.error, 5000);
  for (let i = S.tabs.length - 1; i >= 0; i--) if (S.tabs[i].path === p || S.tabs[i].path.startsWith(p + "/")) S.tabs.splice(i, 1);
  if (S.active >= S.tabs.length) S.active = S.tabs.length - 1;
  renderTabs(); showDoc(); await refreshTree(); toast("Moved to .trash");
}
async function opNewFolder(dir) {
  const n = await askText({ title: "New folder", placeholder: "Folder name", ok: "Create", help: dir ? "Inside " + dir : "" });
  if (!n) return;
  const r = await sb.fsops.mkdir((dir ? dir + "/" : "") + n.replace(/[\\:*?"<>|]/g, ""));
  if (!r.ok) return toast(r.error, 5000);
  if (dir) S.expanded.add(dir);
  await refreshTree();
}
async function opNewNote(dir) {
  const n = await askText({ title: "New note", placeholder: "Note name", ok: "Create", help: dir ? "Inside " + dir : "" });
  if (n) createNote(n, dir, true);
}
let treeT = 0;
sb.on("files:changed", () => { clearTimeout(treeT); treeT = setTimeout(refreshTree, 400); });

// ---------- tabs / documents ----------
// a blank "New tab": shows the start screen until you open a note in it
const isBlank = (t) => !!(t && t.blank);
function addTab(tab) { const at = S.active; if (isBlank(S.tabs[at])) { S.tabs[at] = tab; return; } S.tabs.push(tab); S.active = S.tabs.length - 1; }
function newTab() { if (S.view !== "notes") setView("notes"); flush(); const have = S.tabs.findIndex(isBlank); if (have >= 0) S.active = have; else { S.tabs.push({ path: "", blank: true }); S.active = S.tabs.length - 1; } showDoc(); }
function renderTabs() {
  const t = $("#tabs"); t.innerHTML = "";
  S.tabs.forEach((tab, i) => {
    const el = document.createElement("div");
    el.className = "tab" + (i === S.active ? " on" : "") + (tab.dirty ? " dirty" : "");
    el.innerHTML = `<span>${isBlank(tab) ? "New tab" : esc(tab.path.split("/").pop().replace(NOTE, ""))}</span><i class="x">&times;</i>`;
    el.onclick = (e) => { if (e.target.classList.contains("x")) closeTab(i); else { flush(); S.active = i; showDoc(); } };
    el.onauxclick = () => closeTab(i); t.append(el);
  });
  const add = document.createElement("button"); add.className = "tab-add"; add.title = "New tab (Ctrl+T)"; add.textContent = "+"; add.onclick = newTab; t.append(add);
  document.querySelectorAll(".node.file").forEach((n) => n.classList.toggle("active", S.active >= 0 && n.dataset.path === S.tabs[S.active]?.path));
  saveTabs();
}
function closeTab(i) { flush(); S.tabs.splice(i, 1); if (S.active >= S.tabs.length) S.active = S.tabs.length - 1; renderTabs(); showDoc(); }

async function openPath(p, mode) {
  if (S.view !== "notes") setView("notes");
  const i = S.tabs.findIndex((t) => t.path === p);
  if (i >= 0) { flush(); const b = S.tabs.findIndex(isBlank); S.active = i; if (b >= 0 && b !== i) { S.tabs.splice(b, 1); if (b < i) S.active = i - 1; } if (mode) S.mode = mode; showDoc(); return; }
  flush();
  if (IMG.test(p)) { addTab({ path: p, img: true }); showDoc(); return; }
  if (!NOTE.test(p)) { sb.reveal(p); return; }
  let text = ""; try { text = await sb.read(p); } catch (e) { text = "Could not open: " + e; }
  addTab({ path: p, text, dirty: false }); S.mode = mode || SET.startMode;
  S.recent = [p, ...S.recent.filter((x) => x !== p)].slice(0, 40); keep("sb-recent", S.recent); renderRecent();
  showDoc(); events.emit("note-open", { path: p });
}
function flush() {
  clearTimeout(S.saveT);
  const t = S.tabs[S.active];
  if (t && t.dirty && !t.img) { t.dirty = false; sb.write(t.path, t.text); renderTabs(); events.emit("note-save", { path: t.path }); }
}
// ---- the editor (CodeMirror, loaded on first edit) ----
let cm = null;
async function mountEditor(t) {
  const mod = await loadEditor();
  const box = $("#cm");
  if (cm) cm.destroy();
  cm = mod.createEditor(box, {
    text: t.text, tabSize: SET.tabSize, spellcheck: SET.spellcheck, hint: "Start writing. Type [[ to link a note.", notes: () => S.recs,
    onChange: (txt) => { const tt = S.tabs[S.active]; if (!tt || tt.img) return; tt.text = txt; tt.dirty = true; renderTabs(); clearTimeout(S.saveT); S.saveT = setTimeout(flush, SET.autosave); },
  });
  cm.focus();
}
function unmountEditor() { if (cm) { cm.destroy(); cm = null; } const b = $("#cm"); if (b) b.innerHTML = ""; }

async function showDoc() {
  const t = S.tabs[S.active];
  const none = !t || isBlank(t);
  $("#welcome").hidden = !none; $("#doc").hidden = none; $("#crumb").textContent = none ? "" : t.path; renderTabs();
  if (none) { unmountEditor(); renderWelcome(); refreshRight(); return; }
  const ed = $("#cm"), pv = $("#preview");
  if (t.img) { unmountEditor(); ed.hidden = true; pv.hidden = false; pv.innerHTML = `<img src="${await sb.url(t.path)}">`; $("#btn-mode").hidden = true; refreshRight(); return; }
  $("#btn-mode").hidden = false;
  const edit = S.mode === "edit"; ed.hidden = !edit; pv.hidden = edit; $("#btn-mode").textContent = edit ? "Read" : "Edit";
  if (edit) await mountEditor(t); else { unmountEditor(); await renderPreview(t); }
  refreshRight();
}

function mdToHtml(text, dir) {
  const embeds = [];
  text = text.replace(/!\[\[([^\]\|]+)(?:\|([^\]]*))?\]\]/g, (_m, name) => { embeds.push(name.trim()); return `<img data-embed="${embeds.length - 1}" alt="${esc(name)}">`; });
  text = text.replace(/\[\[([^\]\|#\n]+)(#[^\]\|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (_m, name, _h, alias) => `<a class="wl" data-t="${esc(name.trim())}">${esc((alias || name).trim())}</a>`);
  let html = marked.parse(text);
  html = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "").replace(/<iframe[\s\S]*?<\/iframe>/gi, "");
  return { html, embeds, dir };
}
async function hydrate(root, embeds, dir) {
  root.querySelectorAll("a.wl").forEach(async (a) => {
    const dst = await sb.resolve(a.dataset.t);
    if (!dst) a.classList.add("miss");
    a.onclick = (e) => { e.preventDefault(); if (dst) openPath(dst); else if (root.id === "preview") createNote(a.dataset.t, dir); };
  });
  root.querySelectorAll("img[data-embed]").forEach(async (img) => {
    const name = embeds[+img.dataset.embed];
    for (const cand of [dir ? dir + "/" + name : name, name, "attachments/" + name]) { if (await sb.exists(cand)) { img.src = await sb.url(cand); return; } }
    img.replaceWith(Object.assign(document.createElement("span"), { textContent: "[missing: " + name + "]", style: "color:var(--faint)" }));
  });
  root.querySelectorAll("img:not([data-embed])").forEach(async (img) => {
    const src = img.getAttribute("src") || ""; if (/^(https?:|data:|file:)/.test(src)) return;
    const rel = decodeURIComponent(src), cand = rel.startsWith("/") ? rel.slice(1) : (dir ? dir + "/" : "") + rel;
    if (await sb.exists(cand)) img.src = await sb.url(cand);
  });
  root.querySelectorAll("a[href^='http']").forEach((a) => { a.onclick = (e) => { e.preventDefault(); sb.openExternal(a.href); }; });
}
async function renderPreview(t) {
  let text = t.text, props = "";
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (fm) { text = text.slice(fm[0].length); props = '<div class="props">' + fm[1].split(/\r?\n/).filter((l) => l.includes(":")).map((l) => { const k = l.indexOf(":"); return `<div><b>${esc(l.slice(0, k))}</b>${esc(l.slice(k + 1).trim())}</div>`; }).join("") + "</div>"; }
  const dir = t.path.includes("/") ? t.path.slice(0, t.path.lastIndexOf("/")) : "";
  const { html, embeds } = mdToHtml(text, dir);
  const pv = $("#preview"); pv.innerHTML = props + html; $("#doc").scrollTop = 0;
  await hydrate(pv, embeds, dir);
  for (const fn of mdProcessors) { try { fn(pv, { path: t.path }); } catch (e) { console.error("[markdown plugin]", e); } }
}

async function createNote(name, dir, force = false) {
  if (SET.newNoteFolder && !force) dir = SET.newNoteFolder;
  const p = (dir ? dir + "/" : "") + name.replace(/[\\:*?"<>|]/g, "") + ".md";
  const body = tpl(name);
  await sb.write(p, body);
  addTab({ path: p, text: body, dirty: false }); S.mode = "edit";
  setView("notes"); showDoc(); sb.indexStart();
}
$("#btn-new").onclick = async () => { const n = await askText({ title: "New note", placeholder: "Note name", ok: "Create" }); if (n) createNote(n, S.tabs[S.active] ? dirOf(S.tabs[S.active].path) : ""); };
$("#btn-mode").onclick = toggleMode;
function toggleMode() { if (S.view !== "notes" || !S.tabs[S.active]) return; flush(); S.mode = S.mode === "edit" ? "read" : "edit"; showDoc(); }
$("#btn-reveal").onclick = () => S.tabs[S.active] && sb.reveal(S.tabs[S.active].path);
$("#btn-right").onclick = () => $("#app").classList.toggle("noright");

async function refreshRight() {
  const t = S.tabs[S.active], backs = $("#backs"), out = $("#outline");
  if (!t || t.img) { backs.innerHTML = '<div class="more">Open a note</div>'; out.innerHTML = ""; return; }
  const bl = await sb.backlinks(t.path);
  backs.innerHTML = bl.length ? "" : '<div class="more">No backlinks</div>';
  for (const b of bl) { const d = document.createElement("div"); d.className = "res"; d.innerHTML = `<b>${esc(b.title)}</b><i>${esc(b.ctx)}</i>`; d.onclick = () => openPath(b.path); backs.append(d); }
  out.innerHTML = "";
  [...t.text.matchAll(/^(#{1,4})\s+(.+)$/gm)].forEach((m, idx) => {
    const a = document.createElement("a"); a.textContent = m[2].replace(/[*_`]/g, ""); a.style.paddingLeft = 6 + (m[1].length - 1) * 12 + "px";
    a.onclick = () => { if (S.mode === "read") [...$("#preview").querySelectorAll("h1,h2,h3,h4")][idx]?.scrollIntoView({ block: "start" }); };
    out.append(a);
  });
}

// ---------- search / recent / switcher (+ command palette) ----------
document.querySelectorAll("#sidetabs button").forEach((b) => (b.onclick = () => showPanel(b.dataset.p)));
function showPanel(p) {
  if (S.view !== "notes") setView("notes");
  document.querySelectorAll("#sidetabs button").forEach((x) => x.classList.toggle("on", x.dataset.p === p));
  document.querySelectorAll(".panel").forEach((x) => x.classList.toggle("on", x.id === "panel-" + p));
  if (p === "search") $("#q").focus();
}
let qT = 0;
$("#q").addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(async () => {
  const q = $("#q").value.trim(), box = $("#results"); if (!q) { box.innerHTML = ""; return; }
  const r = await sb.search(q); box.innerHTML = r.length ? "" : '<div class="more">No results</div>';
  for (const h of r) { const d = document.createElement("div"); d.className = "res"; d.innerHTML = `<b>${esc(h.title)}</b><small>${esc(h.path)}</small>${h.snip ? `<i>${esc(h.snip)}</i>` : ""}`; d.onclick = () => openPath(h.path); box.append(d); }
}, 140); });
function renderRecent() {
  const box = $("#recent"); box.innerHTML = S.recent.length ? "" : '<div class="more">Nothing opened yet</div>';
  for (const p of S.recent) { const d = document.createElement("div"); d.className = "res"; d.innerHTML = `<b>${esc(p.split("/").pop().replace(NOTE, ""))}</b><small>${esc(p)}</small>`; d.onclick = () => openPath(p); box.append(d); }
}
renderRecent();

const coreCommands = [
  ["go-notes", "Go to Notes", () => setView("notes")], ["go-dash", "Go to Dashboard", () => setView("dash")], ["go-brain", "Go to Graph (3D)", () => setView("brain")],
  ["go-chat", "Ask AI", () => setView("chat")], ["go-settings", "Settings", () => setView("settings")], ["go-plugins", "Plugins", () => setView("plugins")], ["new-note", "New note", () => $("#btn-new").click()],
  ["reindex", "Re-scan vault", () => sb.indexStart(false)], ["reindex-full", "Full re-scan vault", () => sb.indexStart(true)], ["open-vault", "Open another vault", () => sb.vaultPick()],
  ["toggle-links", "Toggle links panel", () => $("#btn-right").click()], ["search", "Search all notes", () => showPanel("search")],
];
coreCommands.forEach(([id, name, run]) => commands.register({ id: "core:" + id, name, run, plugin: "SecondBrain" }));

let swSel = 0, swItems = [];
function openSwitcher(pre) { $("#switcher").hidden = false; $("#sw-in").value = pre || ""; $("#sw-in").focus(); swUpdate(); }
function swUpdate() {
  const raw = $("#sw-in").value;
  if (raw.startsWith(">")) {
    const q = raw.slice(1).trim().toLowerCase();
    swItems = commands.all().filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ title: c.name, path: c.plugin, cmd: c.run })); swSel = 0; swDraw(); return;
  }
  const terms = raw.toLowerCase().trim().split(/\s+/).filter(Boolean), scored = [];
  for (const r of S.recs) {
    const lt = r.title.toLowerCase(), lp = r.path.toLowerCase(); let s = 0, ok = true;
    for (const t of terms) { if (lt.startsWith(t)) s += 60; else if (lt.includes(t)) s += 40; else if (lp.includes(t)) s += 10; else { ok = false; break; } }
    if (ok) scored.push([s + (S.recent.includes(r.path) ? 25 : 0) + r.mtime / 1e14, r]);
  }
  scored.sort((a, b) => b[0] - a[0]); swItems = scored.slice(0, 40).map((x) => x[1]); swSel = 0; swDraw();
}
function swDraw() {
  const box = $("#sw-list"); box.innerHTML = "";
  swItems.forEach((r, i) => { const d = document.createElement("div"); d.className = "res" + (i === swSel ? " sel" : ""); d.innerHTML = `<b>${esc(r.title)}</b><small>${esc(r.path)}</small>`; d.onclick = () => { closeSwitcher(); r.cmd ? r.cmd() : openPath(r.path); }; box.append(d); });
  box.children[swSel]?.scrollIntoView({ block: "nearest" });
}
function closeSwitcher() { $("#switcher").hidden = true; }
$("#sw-in").addEventListener("input", swUpdate);
$("#sw-in").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { swSel = Math.min(swItems.length - 1, swSel + 1); swDraw(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { swSel = Math.max(0, swSel - 1); swDraw(); e.preventDefault(); }
  else if (e.key === "Enter" && swItems[swSel]) { const it = swItems[swSel]; closeSwitcher(); it.cmd ? it.cmd() : openPath(it.path); }
});
$("#switcher").addEventListener("mousedown", (e) => { if (e.target.id === "switcher") closeSwitcher(); });

// ---------- Brain (3D) ----------
async function graph() { if (!S.graph) { const g = await loadGraph(); S.graph = g.buildGraph(S.recs, S.links); } return S.graph; }
let brainToken = 0;
async function openBrain() {
  const hostEl = $("#v-brain"); hostEl.innerHTML = "";
  if (!S.recs.length) { hostEl.innerHTML = '<div class="more" style="padding:30px">Index is still building...</div>'; return; }
  const token = ++brainToken;
  const [mod, g] = await Promise.all([loadBrain(), graph()]);
  if (token !== brainToken || !HUB_VIEWS.has(S.view)) return;   // the user already left
  const root = document.createElement("div"); root.style.cssText = "position:absolute;inset:0"; hostEl.append(root);
  S.brain = mod.renderBrain(root, g, { open: (p) => openPath(p), activePath: () => core.activePath(), openView: () => setView("custom") });
}
function closeBrain() { brainToken++; if (S.brain) { try { S.brain.dispose(); } catch { /* ignore */ } S.brain = null; } $("#v-brain").innerHTML = ""; }

// Free the 3D view's memory when the window has been hidden for a while; it reopens on return.
let suspendT = 0, suspended = false;
document.addEventListener("visibilitychange", () => {
  clearTimeout(suspendT);
  if (document.hidden) {
    suspendT = setTimeout(() => { if (HUB_VIEWS.has(S.view) && S.brain) { closeBrain(); suspended = true; } }, 45000);
  } else if (suspended) { suspended = false; if (HUB_VIEWS.has(S.view)) openBrain(); }
});

// ---------- Dashboard ----------
async function openDash() {
  const hostEl = $("#v-dash"); hostEl.innerHTML = "";
  if (!S.recs.length) { hostEl.innerHTML = '<div class="more" style="padding:30px">Index is still building...</div>'; return; }
  const paths = new Set(S.recs.map((r) => r.path));
  const boards = S.recs.filter((r) => /status|handoff|roadmap|todo|plan/i.test(r.title)).sort((a, b) => b.mtime - a.mtime).slice(0, 6).map((r) => ({ label: r.title, path: r.path }));
  const ch = S.recs.map((r) => r.path.match(/^(.*\/)?(changes|changelog)\//i)).find(Boolean);
  const changes = ch ? ((ch[1] || "") + ch[2]).replace(/\/$/, "") : "";
  const [dm, g] = await Promise.all([loadDash(), graph()]);
  if (S.view !== "dash") return;
  const root = document.createElement("div"); hostEl.append(root);
  S.dash = dm.renderDashboard(root, {
    vaultName: S.vault ? S.vault.name : "", builtAt: Date.now(),
    recs: S.recs.map((r) => ({ path: r.path, title: r.title, mtime: r.mtime, words: r.words || 0, links: r.links || 0, tags: r.tags || [] })),
    graph: g, projectName: S.vault ? S.vault.name : "", boards, changesFolder: changes,
    quickLinks: ["Home.md", "README.md", "Index.md"].filter((p) => paths.has(p)).map((p) => ({ label: p.replace(NOTE, ""), path: p })),
    exists: (p) => paths.has(p), open: (p) => openPath(p), activePath: () => core.activePath(),
    actions: { ask: () => setView("chat"), brain: () => setView("brain"), refresh: () => sb.indexStart() },
  });
}

// ---------- Home (widgets) + Universe (particle galaxy) + quick capture ----------
const dailyFolder = () => (S.recs.some((r) => r.path.startsWith("Journal/")) ? "Journal" : S.recs.some((r) => r.path.startsWith("Daily/")) ? "Daily" : "Journal");
const dailyPath = (d) => `${dailyFolder()}/${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.md`;
async function openDaily(d) {
  const p = dailyPath(d);
  if (!S.recs.some((r) => r.path === p) && !(await sb.exists(p))) { await sb.write(p, `# ${p.split("/").pop().replace(".md", "")}\n\n`); sb.indexStart(); }
  openPath(p, "edit");
}
async function captureText(text) {
  const d = new Date(), p = dailyPath(d), hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  let cur = ""; try { cur = await sb.read(p); } catch { cur = `# ${p.split("/").pop().replace(".md", "")}\n`; }
  const t = S.tabs.find((x) => x.path === p); if (t && t.dirty) { cur = t.text; t.dirty = false; }
  const out = cur.replace(/\s*$/, "") + `\n\n- ${hm} ${text.replace(/\n+/g, "\n  ")}\n`;
  await sb.write(p, out); if (t) t.text = out; sb.indexStart(); toast("Saved to " + p.split("/").pop());
}
async function openRecord() { const m = await loadHome(); m.openRecord({ dailyPath, capture: captureText, toast }); }
let homeH = null, uniH = null, homeTok = 0, uniTok = 0;
const homeCtx = () => ({
  vaultName: S.vault ? S.vault.name : "", recs: S.recs, exists: (p) => S.recs.some((r) => r.path === p), dailyPath, openDaily,
  open: (p) => openPath(p), go: (v) => setView(v), record: openRecord,
  ask: (q) => { setView("chat"); setTimeout(() => { $("#chat-in").value = q; $("#chat-send").click(); }, 80); },
  openFolder: (name) => { setView("notes"); if (name !== "(root)") { S.expanded.add(name); keep("sb-expanded", [...S.expanded]); refreshTree(); } },
  getCity: () => store("sb-city", ""), setCity: (c) => keep("sb-city", c),
  activity: () => S.activity,
  onActivity: (fn) => { const f = () => fn(); const off = events.on("agent-activity", f); return typeof off === "function" ? off : () => {}; },
});
async function openHome() {
  const hostEl = $("#v-home"); hostEl.innerHTML = ""; const tok = ++homeTok;
  if (!S.recs.length) { hostEl.innerHTML = '<div class="more" style="padding:30px">Index is still building...</div>'; return; }
  const m = await loadHome(); if (tok !== homeTok || S.view !== "home") return;
  const root = document.createElement("div"); hostEl.append(root); homeH = m.renderHome(root, homeCtx());
}
function closeHome() { homeTok++; if (homeH) { try { homeH.dispose(); } catch { /* ignore */ } homeH = null; } $("#v-home").innerHTML = ""; }
async function openUniverse() {
  const hostEl = $("#v-universe"); hostEl.innerHTML = ""; const tok = ++uniTok;
  if (!S.recs.length) { hostEl.innerHTML = '<div class="more" style="padding:30px">Index is still building...</div>'; return; }
  const m = await loadHome(); if (tok !== uniTok || S.view !== "universe") return;
  const root = document.createElement("div"); root.style.cssText = "position:absolute;inset:0"; hostEl.append(root);
  uniH = m.renderUniverse(root, { recs: S.recs, open: (p) => openPath(p), links: (p) => Object.keys(S.links[p] || {}) });
}
function closeUniverse() { uniTok++; if (uniH) { try { uniH.dispose(); } catch { /* ignore */ } uniH = null; } $("#v-universe").innerHTML = ""; }
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.body.classList.contains("fs") && S.view !== "brain" && HUB_VIEWS.has(S.view) && !document.querySelector(".rc-ov") && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) setView("brain"); });
window.addEventListener("keydown", (e) => { if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "r") { e.preventDefault(); openRecord(); } });

// ---------- hub tab strip (Home / Universe / Brain / Calendar / Today / Search / AI / Ask / Stats / Custom) ----------
const HUB_PANES = new Set(["calendar", "today", "find", "ai", "custom"]);
const HUB_VIEWS = new Set(["home", "universe", "brain", "dash", "chat", ...HUB_PANES]);
let paneH = null, paneTok = 0;
async function drawHubBar(v) {
  const bar = $("#hubbar"); if (!bar) return;
  const on = HUB_VIEWS.has(v); bar.hidden = !on; $("#app").classList.toggle("hubbed", on); $("#app").classList.toggle("hub-over", on && v !== "brain");
  if (!on) return;
  const m = await loadHome(); if (S.view !== v) return;
  m.renderHubBar(bar, v, (id) => setView(id), { vault: S.vault ? S.vault.name : "", count: S.recs.length, folders: m.categories(S.recs), openFolder: homeCtx().openFolder, newNote: () => opNewNote("") });
}
async function openPane(name) {
  const hostEl = $("#v-hub"); hostEl.innerHTML = ""; const tok = ++paneTok;
  const m = await loadHome(); if (tok !== paneTok || S.view !== name) return;
  const root = document.createElement("div"); hostEl.append(root);
  paneH = m.renderPane(name, root, Object.assign(homeCtx(), {
    readDaily: async () => { try { return await sb.read(dailyPath(new Date())); } catch { return ""; } },
    search: (q) => sb.search(q), toast, tokenLine: () => "",
    brainApi: () => (S.brain && S.brain.api) || null,
  }));
}
function closePane() { paneTok++; if (paneH) { try { paneH.dispose(); } catch { /* ignore */ } paneH = null; } $("#v-hub").innerHTML = ""; }

// ---------- AI chat ----------
const BUILTIN_PROVIDERS = [
  { id: "mcp", name: "Your AI (MCP)", mcp: true, about: "Connect Claude, ChatGPT, Codex, Cursor or any MCP-capable AI by pasting one line into it. You type here, your AI answers here.", help: "" },
  { id: "codex", name: "Codex (CLI)", cli: true, about: "OpenAI Codex running on this computer. Needs the codex CLI installed and signed in.", help: "Install with: npm i -g @openai/codex, then run: codex login" },
  { id: "claude", name: "Claude (CLI)", cli: true, about: "Claude running on this computer through Claude Code. Needs the claude CLI installed and signed in.", help: "Install Claude Code, then run: claude auth login" },
];
const connected = () => store("sb-connected", {});
const setConnected = (id, on) => { const c = connected(); if (on) c[id] = true; else delete c[id]; keep("sb-connected", c); };
function allProviders() { return [...BUILTIN_PROVIDERS, ...chatProviders.all()]; }
function liveProviders() { const c = connected(); return allProviders().filter((p) => c[p.id]); }
function fillProviders() {
  const sel = $("#chat-target"), cur = sel.value || store("sb-target", "codex"); sel.innerHTML = "";
  const list = liveProviders();
  for (const p of list) { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name + (p.plugin ? " (" + p.plugin + ")" : ""); sel.append(o); }
  sel.value = list.some((p) => p.id === cur) ? cur : (list[0] ? list[0].id : "");
  if (S.view === "chat") renderChat();
}
// Checking a provider: CLIs are detected on this computer, plugin providers can supply their own test().
async function checkProvider(p) {
  if (p.mcp) { const st = await sb.mcp.status(); return st.agents.length ? { ok: true, text: "Connected: " + st.agents.map((a) => a.who).join(", ") } : { ok: false, text: "No AI has connected yet. Paste the line below into your AI." }; }
  if (p.cli) {
    const r = await sb.detect(p.id);
    if (!r.installed) return { ok: false, text: "Not installed. " + p.help };
    if (r.loggedIn === false) return { ok: false, text: "Installed but not signed in. " + p.help };
    return { ok: true, text: r.detail };
  }
  if (typeof p.test === "function") { try { const r = await p.test(); return { ok: !!r.ok, text: r.detail || (r.ok ? "Connected." : "Could not connect.") }; } catch (e) { return { ok: false, text: String(e && e.message ? e.message : e) }; } }
  return { ok: true, text: p.id === "live" ? "Ready. Needs an AI session running to answer." : "Ready." };
}
let mcpPoll = 0;
function copyBox(label, text) {
  const d = mk("div", "cp-box"); d.append(mk("small", "", esc(label)));
  const pre = mk("pre", "", ""); pre.textContent = text; const b = mk("button", "", "Copy");
  b.onclick = () => { navigator.clipboard.writeText(text); b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1400); };
  d.append(pre, b); return d;
}
function renderConnect(box) {
  clearInterval(mcpPoll); box.innerHTML = "";
  const head = mk("div", "cn-head", "<h3>Connect your AI</h3><p>SecondBrain does not run an AI itself. Your own AI connects to it through MCP, then you chat with it right here. Paste one line into your AI and it is connected.</p>");
  const wrap = mk("div", "cn-mcp"), status = mk("div", "cn-live", "Waiting for your AI to connect...");
  const guide = mk("div", "cn-steps");
  sb.agent.info().then((info) => {
    const q = (p) => '"' + p + '"';
    const cmd = (bin) => `${bin} mcp add secondbrain -- node ${q(info.mcp)}`;
    const json = JSON.stringify({ mcpServers: { secondbrain: { command: "node", args: [info.mcp] } } }, null, 2);
    const first = "Use the secondbrain MCP server. Start by calling wait_for_user_message in a loop. Answer each question with get_context (so you read only the passages you need) and reply with say_in_app, passing reply_to = the message id.";
    const AIS = [["claude", "Claude Code", () => copyBox("Run this in a terminal", cmd("claude"))], ["codex", "Codex", () => copyBox("Run this in a terminal", cmd("codex"))],
      ["desktop", "Claude Desktop", () => copyBox("Add to claude_desktop_config.json (Settings > Developer > Edit config), then restart it", json)], ["cursor", "Cursor", () => copyBox("Add to ~/.cursor/mcp.json (or Settings > MCP)", json)], ["other", "Another AI", () => copyBox("Paste into any MCP app's server config", json)]];
    let pick = store("sb-ai", "claude");
    const chips = mk("div", "ai-chips"), setup = mk("div", "ai-setup");
    const drawSetup = () => { setup.innerHTML = ""; setup.append((AIS.find((x) => x[0] === pick) || AIS[0])[2]()); chips.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === pick)); };
    for (const [id, label] of AIS) { const b = mk("button", "ai-chip", esc(label)); b.dataset.id = id; b.onclick = () => { pick = id; keep("sb-ai", id); drawSetup(); }; chips.append(b); }
    guide.append(mk("h4", "", "1. Pick your AI"), chips, setup); drawSetup();
    guide.append(mk("h4", "", "2. Tell your AI to listen"), copyBox("Paste this into your AI's chat (optional: SecondBrain starts Claude for you when you are signed in)", first));
    if (!info.enabled) {
      const warn = mk("div", "cn-warn", "Agent control is off, so your AI could not reply here. "); const t = mk("button", "primary", "Turn on agent control");
      t.onclick = async () => { await sb.agent.enable(true); warn.remove(); toast("Agent control on"); }; warn.append(t); guide.prepend(warn);
    }
  });
  const finish = async () => { const r = await checkProvider(allProviders().find((p) => p.id === "mcp")); if (r.ok) { clearInterval(mcpPoll); setConnected("mcp", true); keep("sb-target", "mcp"); status.className = "cn-live ok"; status.textContent = r.text; toast("AI connected"); fillProviders(); S.showConnect = false; renderChat(); return true; } return false; };
  mcpPoll = setInterval(() => { if (!box.isConnected || box.hidden) return clearInterval(mcpPoll); finish(); }, 1800);
  wrap.append(status, guide); box.append(head, wrap);
  const con = connected();
  const others = [];
  if (others.length) {
    const adv = mk("details", "cn-adv"); adv.append(mk("summary", "", "Other ways to connect (advanced)"));
    const grid = mk("div", "cn-grid");
    for (const p of others) {
      const card = mk("div", "cn-card" + (con[p.id] ? " on" : "")); card.append(mk("b", "", esc(p.name) + (p.plugin ? ` <small>${esc(p.plugin)}</small>` : "")), mk("p", "", esc(p.about || "Provided by a plugin.")));
      const st = mk("div", "cn-status", con[p.id] ? "Connected" : "Not connected"), b = mk("button", con[p.id] ? "" : "primary", con[p.id] ? "Disconnect" : "Connect");
      b.onclick = async () => {
        if (con[p.id]) { setConnected(p.id, false); fillProviders(); renderChat(); return; }
        b.disabled = true; b.textContent = "Checking..."; const rr = await checkProvider(p);
        if (rr.ok) { setConnected(p.id, true); keep("sb-target", p.id); toast(p.name + " connected"); fillProviders(); renderChat(); } else { b.disabled = false; b.textContent = "Check again"; st.textContent = rr.text; st.classList.add("bad"); }
      };
      card.append(st, b); grid.append(card);
    }
    adv.append(grid); box.append(adv);
  }
  if (liveProviders().length) { const back = mk("button", "", "Back to chat"); back.style.marginTop = "14px"; back.onclick = () => { S.showConnect = false; renderChat(); }; box.append(back); }
}
const SUGGEST = ["What did I write most recently?", "Summarize the main topics in this vault", "Which notes have no links yet?", "What are the open TODOs?"];
function renderChat() {
  renderSessionBar();
  const log = $("#chat-log"), cbox = $("#chat-connect"), gate = !liveProviders().length || S.showConnect;
  cbox.hidden = !gate; log.hidden = gate; $("#chat-box").hidden = gate; $("#chat-target").hidden = true; $("#chat-note").parentElement.hidden = gate; $("#chat-edit").parentElement.hidden = true; $("#chat-clear").hidden = gate;
  if (gate) { renderConnect(cbox); return; }
  log.innerHTML = "";
  if (!S.chat.length) {
    log.innerHTML = `<div class="empty-chat"><h3>Ask anything about your vault</h3><div>I search your ${S.recs.length.toLocaleString()} notes first, then answer from them.</div><div class="sugg">${SUGGEST.map((s) => `<button>${esc(s)}</button>`).join("")}</div></div>`;
    log.querySelectorAll(".sugg button").forEach((b) => (b.onclick = () => { $("#chat-in").value = b.textContent; sendChat(); }));
    return;
  }
  for (const m of S.chat) addMsg(m);
  log.scrollTop = log.scrollHeight;
}
function msgEl(m) {
  const d = document.createElement("div");
  if (m.pending) {
    d.className = "think";
    d.innerHTML = `<i></i><span>${esc(m._id ? (m.who || "Your AI") + " is working on it..." : "Asking " + (m.who || "the AI") + "...")}</span>`;
    return d;
  }
  d.className = "msg " + (m.role === "user" ? "u" : "a") + (m.err ? " err" : "") + (m.agent ? " agent" : "");
  if (m.role === "user") { d.textContent = m.text; return d; }
  if (m.agent) { const w = document.createElement("div"); w.className = "who"; w.textContent = m.who; d.append(w); }
  const body = document.createElement("div");
  const { html, embeds } = mdToHtml(m.text, ""); body.innerHTML = html; hydrate(body, embeds, ""); d.append(body);
  if (m.sources && m.sources.length) { const s = document.createElement("div"); s.className = "srcs"; m.sources.forEach((p) => { const c = document.createElement("span"); c.textContent = p.split("/").pop().replace(NOTE, ""); c.title = p; c.onclick = () => openPath(p); s.append(c); }); d.append(s); }
  if (m.ms && !m.agent) { const mt = document.createElement("div"); mt.className = "meta"; mt.textContent = `${m.who || ""} ${(m.ms / 1000).toFixed(1)}s`; d.append(mt); }
  return d;
}
function addMsg(m) { const d = msgEl(m); $("#chat-log").append(d); return d; }
// ---- chat sessions: several conversations, each answered by its own AI (or any connected one) ----
(() => {
  const saved = store("sb-chats", null), old = store("sb-chat", []).filter((m) => !m.pending);
  S.sessions = saved && saved.sessions && saved.sessions.length ? saved.sessions.map((s) => ({ ...s, msgs: (s.msgs || []).filter((m) => !m.pending) })) : [{ id: "s1", name: "Chat 1", ai: "auto", msgs: old }];
  S.sid = saved && S.sessions.some((s) => s.id === saved.sid) ? saved.sid : S.sessions[0].id;
  Object.defineProperty(S, "chat", { get() { return curSession().msgs; }, set(v) { curSession().msgs = v; } });
})();
function curSession() { return S.sessions.find((s) => s.id === S.sid) || S.sessions[0]; }
const persistChat = () => keep("sb-chats", { sid: S.sid, sessions: S.sessions.map((s) => ({ id: s.id, name: s.name, ai: s.ai, msgs: s.msgs.filter((m) => !m.pending).slice(-40) })) });
function newSession() {
  const n = Math.max(0, ...S.sessions.map((s) => Number(s.id.slice(1)) || 0)) + 1;
  S.sessions.push({ id: "s" + n, name: "Chat " + (S.sessions.length + 1), ai: curSession().ai, msgs: [] }); S.sid = "s" + n; persistChat(); renderChat();
}
function closeSession(id) {
  if (S.sessions.length < 2) return; const i = S.sessions.findIndex((s) => s.id === id);
  if (S.sessions[i].msgs.length && !confirm("Close \"" + S.sessions[i].name + "\" and delete its messages?")) return;
  S.sessions.splice(i, 1); if (S.sid === id) S.sid = S.sessions[Math.max(0, i - 1)].id; persistChat(); renderChat();
}
async function renderSessionBar() {
  const bar = $("#chat-sessions"); bar.innerHTML = "";
  for (const s of S.sessions) {
    const t = mk("div", "cs-tab" + (s.id === S.sid ? " on" : "") + (s.unread ? " unread" : ""), `<span>${esc(s.name)}</span>${S.sessions.length > 1 ? '<i class="x">&times;</i>' : ""}`);
    t.title = (s.ai === "auto" ? "Any connected AI" : s.ai) + " (double-click to rename)";
    t.onclick = (e) => { if (e.target.classList.contains("x")) return closeSession(s.id); s.unread = false; S.sid = s.id; persistChat(); renderChat(); };
    t.ondblclick = async () => { const n = await askText({ title: "Rename chat", value: s.name, ok: "Rename" }); if (n) { s.name = n.slice(0, 30); persistChat(); renderSessionBar(); } };
    bar.append(t);
  }
  const add = mk("button", "cs-add", "+"); add.title = "New chat"; add.onclick = newSession; bar.append(add);
  // who answers this chat: any connected AI, or one of the AIs that have connected
  const sel = $("#chat-ai"), st = await sb.mcp.status(), names = st.agents.map((a) => a.who), cur = curSession();
  sel.innerHTML = ""; for (const [v, l] of [["auto", "Any connected AI"], ...names.map((n) => [n, n])]) { const o = mk("option"); o.value = v; o.textContent = l; sel.append(o); }
  if (cur.ai !== "auto" && !names.includes(cur.ai)) { const o = mk("option"); o.value = cur.ai; o.textContent = cur.ai + " (not connected)"; sel.append(o); }
  sel.value = cur.ai; sel.onchange = () => { cur.ai = sel.value; persistChat(); renderSessionBar(); };
}
sb.on("mcp:agents", () => { if (S.view === "chat") renderSessionBar(); });
// Every message is answered on its own, so you can keep sending while earlier ones are still working.
async function sendChat() {
  const inp = $("#chat-in"), text = inp.value.trim(); if (!text) return;
  if (!liveProviders().length) { S.showConnect = true; renderChat(); return; }
  inp.value = "";
  if (!S.chat.length) $("#chat-log").innerHTML = "";
  const target = $("#chat-target").value, prov = allProviders().find((p) => p.id === target), log = $("#chat-log");
  const um = { role: "user", text };
  const am = { role: "assistant", pending: true, who: prov ? prov.name : target, text: "" };
  S.chat.push(um, am); addMsg(um); const slot = addMsg(am); log.scrollTop = log.scrollHeight;
  const note = $("#chat-note").checked ? core.activePath() : null, edits = $("#chat-edit").checked;
  if (target === "mcp") {
    am._id = "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const st = await sb.mcp.status(), ses = curSession(), want = ses.ai !== "auto" ? ses.ai : null;
    if (want && !st.agents.some((a) => a.who === want)) { Object.assign(am, { pending: false, err: true, text: want + " is not connected right now. Pick another AI at the top, or connect it in Connections." }); slot.replaceWith(msgEl(am)); return; }
    if (!st.agents.length) { Object.assign(am, { pending: false, err: true, text: "Your AI is not connected. Open Connections and paste the line into your AI." }); slot.replaceWith(msgEl(am)); return; }
    await sb.mcp.ask({ id: am._id, text, note, to: want });
    am.who = want || st.agents[0].who;
    slot.replaceWith(msgEl(Object.assign(am, { waitMcp: true })));
    return;
  }
  let r;
  try {
    if (prov && typeof prov.ask === "function") {
      const ctx = await sb.context(text, note), t0 = performance.now();
      const out = await prov.ask({ prompt: text, context: ctx.text, sources: ctx.paths, notePath: note });
      r = { ok: true, text: String(out), ms: performance.now() - t0, sources: ctx.paths };
    } else r = await sb.chat({ target, prompt: text, notePath: note, edits });
  } catch (e) { r = { ok: false, text: String(e && e.message ? e.message : e), ms: 0, sources: [] }; }
  Object.assign(am, { pending: false, text: r.text, sources: r.sources, ms: r.ms, err: !r.ok });
  if (slot.isConnected) { slot.replaceWith(msgEl(am)); const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 160; if (nearBottom) log.scrollTop = log.scrollHeight; }
  persistChat();
}
$("#chat-send").onclick = sendChat;
$("#chat-in").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } });
$("#chat-conn").onclick = () => { S.showConnect = true; renderChat(); };
$("#chat-clear").onclick = () => { S.chat = []; persistChat(); renderChat(); };
$("#chat-target").onchange = () => keep("sb-target", $("#chat-target").value);
fillProviders();

// ---------- updates + update log ----------
const UPD = { s: null };
function mdSection(md, ver) {   // the "## <ver>" block of CHANGELOG.md (or the newest one)
  const parts = md.split(/^## /m).slice(1);
  const hit = parts.find((p) => p.startsWith(ver)) || parts[0] || "";
  return hit ? "## " + hit.trim() : "";
}
function showUpdateLog(title, md, actions = []) {
  document.getElementById("upd-modal")?.remove();
  const m = mk("div", "", `<div class="box"><h3>${esc(title)}</h3><div class="upd-body"></div><div class="dlg-row"></div></div>`); m.id = "upd-modal";
  const { html } = mdToHtml(md || "No notes for this version.", ""); m.querySelector(".upd-body").innerHTML = html;
  const row0 = m.querySelector(".dlg-row");
  for (const [label, fn, cls] of actions) { const b = mk("button", cls || "", esc(label)); b.onclick = () => { m.remove(); fn && fn(); }; row0.append(b); }
  const close = mk("button", actions.length ? "" : "primary", actions.length ? "Later" : "Close"); close.onclick = () => m.remove(); row0.append(close);
  m.onclick = (e) => { if (e.target === m) m.remove(); };
  document.body.append(m);
}
function updateChip(s) {
  UPD.s = s; const chip = $("#upd-chip"); if (!chip) return;
  if (s.status === "ready") { chip.hidden = false; chip.textContent = "Restart to update to " + s.latest; chip.className = "ib upd ready"; }
  else if (s.status === "downloading") { chip.hidden = false; chip.textContent = "Updating " + s.progress + "%"; chip.className = "ib upd"; }
  else if (s.status === "restarting") { chip.hidden = false; chip.textContent = "Restarting..."; chip.className = "ib upd ready"; }
  else if (s.available) { chip.hidden = false; chip.textContent = "Update " + s.latest + " available"; chip.className = "ib upd"; }
  else chip.hidden = true;
}
function openUpdate() {
  const s = UPD.s; if (!s) return;
  if (s.status === "restarting") return;
  if (s.status === "ready") showUpdateLog("SecondBrain " + s.latest + " is ready", s.notes, [["Restart and update", () => sb.updates.install(), "primary"]]);
  else if (s.status === "downloading") showUpdateLog("Updating to " + s.latest + "... " + s.progress + "%", s.notes);
  else if (s.available) showUpdateLog("SecondBrain " + s.latest + " is available", s.notes, [["Update now", () => { toast("Downloading the update... SecondBrain will restart by itself", 5000); sb.updates.install(); }, "primary"]]);
  else showUpdateLog("You are up to date", "SecondBrain " + s.current + " is the latest version.");
}
$("#upd-chip").onclick = openUpdate;
sb.on("update:state", (s) => {
  const was = UPD.s && UPD.s.available; updateChip(s);
  if (s.available && !was && store("sb-popped", "") !== s.latest) { keep("sb-popped", s.latest); openUpdate(); }   // new version found: show what is new right away
});
let lastFocusCheck = 0;
window.addEventListener("focus", async () => { if (Date.now() - lastFocusCheck < 5 * 60 * 1000) return; lastFocusCheck = Date.now(); if ((await sb.cfg.get()).autoUpdate !== false) sb.updates.check().catch(() => {}); });
sb.updates.state().then(updateChip).catch(() => {});
// after an update, show what changed once
(async () => {
  const ver = S.info && S.info.version ? S.info.version : (await sb.appInfo()).version, last = store("sb-lastver", null);
  keep("sb-lastver", ver);
  if (last && last !== ver) { const md = mdSection(await sb.updates.changelog(), ver); if (md) showUpdateLog("What's new in " + ver, md); }
})().catch(() => {});

// ---------- colour wheel ----------
const hsv2hex = (h, s, v) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""); };
const hex2hsv = (hex) => { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, mx ? d / mx : 0, mx]; };
function openWheel(anchor, startHex, onPick) {
  document.getElementById("wheel")?.remove();
  let [H, Sa, V] = hex2hsv(/^#[0-9a-f]{6}$/i.test(startHex) ? startHex : "#e9a04b");
  const pop = mk("div", "", `<div class="wh-disc"><i class="wh-dot"></i></div><label class="wh-bri">Brightness<input type="range" min="15" max="100" step="1"></label><div class="wh-row"><i class="wh-prev"></i><input class="wh-hex" maxlength="7" spellcheck="false"></div>`);
  pop.id = "wheel"; document.body.append(pop);
  const disc = pop.querySelector(".wh-disc"), dot = pop.querySelector(".wh-dot"), range = pop.querySelector("input[type=range]"), hexIn = pop.querySelector(".wh-hex"), prev = pop.querySelector(".wh-prev");
  const R = 90;
  const paint = (fire) => {
    const hex = hsv2hex(H, Sa, V), a = (H * Math.PI) / 180;
    dot.style.left = R + Math.cos(a) * Sa * R + "px"; dot.style.top = R - Math.sin(a) * Sa * R + "px"; dot.style.background = hex;
    disc.style.setProperty("--v", V); prev.style.background = hex; if (document.activeElement !== hexIn) hexIn.value = hex; range.value = Math.round(V * 100);
    if (fire) onPick(hex);
  };
  const fromPointer = (e) => { const r = disc.getBoundingClientRect(), x = e.clientX - r.left - R, y = R - (e.clientY - r.top); const d = Math.min(R, Math.hypot(x, y)); H = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360; Sa = d / R; paint(true); };
  disc.addEventListener("pointerdown", (e) => { disc.setPointerCapture(e.pointerId); fromPointer(e); disc.onpointermove = fromPointer; });
  disc.addEventListener("pointerup", () => { disc.onpointermove = null; });
  range.oninput = () => { V = range.value / 100; paint(true); };
  hexIn.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(hexIn.value)) { [H, Sa, V] = hex2hsv(hexIn.value); paint(true); } };
  const ar = anchor.getBoundingClientRect();
  pop.style.left = Math.min(ar.left, innerWidth - 232) + "px"; pop.style.top = Math.min(ar.bottom + 8, innerHeight - 330) + "px";
  paint(false);
  const close = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener("pointerdown", close, true); } };
  setTimeout(() => document.addEventListener("pointerdown", close, true), 0);
}

// ---------- settings (Obsidian-style: sections on the left, panel on the right) ----------
const SET_DEFAULTS = {
  accent: "amber", anim: "full", scale: 100, readWidth: 840, uiFont: "system", density: "comfortable", showMem: true, showStatus: true, stars: true, brainPR: "auto",
  editorFont: 14, editorFamily: "mono", lineHeight: 1.65, spellcheck: false, tabSize: 2, autosave: 700, startView: "brain", startMode: "read",
  theme: {}, radius: 10, fontSize: 14, railLabels: true, hiddenRail: [], showRight: true, showTabs: true, customCss: "", restoreTabs: true, newNoteFolder: "", template: "# {{title}}\n\n", toastAgent: true, safeMode: false, askInstall: true,
};
const ACCENTS = { amber: ["#e9a04b", "233,160,75"], ice: ["#6fb8ff", "111,184,255"], mint: ["#3dd9a0", "61,217,160"], rose: ["#ef6b7e", "239,107,126"], slate: ["#aab4c8", "170,180,200"], sand: ["#d8c49a", "216,196,154"] };
const UI_FONTS = { system: '"Segoe UI Variable","Segoe UI",system-ui,sans-serif', serif: 'Georgia,"Times New Roman",serif', mono: "ui-monospace,Consolas,monospace", rounded: '"Trebuchet MS","Segoe UI",system-ui,sans-serif' };
const ED_FONTS = { mono: "ui-monospace,Consolas,monospace", sans: '"Segoe UI Variable","Segoe UI",system-ui,sans-serif', serif: 'Georgia,"Times New Roman",serif' };
const SET = Object.assign({}, SET_DEFAULTS, store("sb-settings", {}));
if (!store("sb-hub-v1", false)) { SET.startView = "brain"; keep("sb-hub-v1", true); keep("sb-settings", SET); }   // Graph is the main page now (one-time)
const THEME_KEYS = [["bg", "Background", "#08090b"], ["panel", "Panels and cards", "#0e1013"], ["text", "Text", "#e6e8ee"], ["muted", "Secondary text", "#9097a5"], ["line", "Borders", "#1d2128"], ["green", "Success colour", "#3dff9a"]];
const PRESETS = {
  Default: {},
  Midnight: { bg: "#05070f", panel: "#0b1020", text: "#dfe6ff", muted: "#8a96bd", line: "#1a2340", green: "#4dffb0" },
  Charcoal: { bg: "#141414", panel: "#1c1c1c", text: "#eeeeee", muted: "#a0a0a0", line: "#2c2c2c", green: "#5fe08a" },
  Forest: { bg: "#070d0a", panel: "#0d1612", text: "#e2f0e8", muted: "#8aa595", line: "#1a2a22", green: "#5dffa0" },
  Ocean: { bg: "#04101a", panel: "#0a1b2a", text: "#e0f0ff", muted: "#86a4bf", line: "#14304a", green: "#3de8c8" },
  Rosewood: { bg: "#120a0c", panel: "#1b1114", text: "#f5e6ea", muted: "#b0929a", line: "#2e1d22", green: "#7be8a0" },
  Paper: { bg: "#1b1a17", panel: "#24221e", text: "#f1ece0", muted: "#aaa392", line: "#37342d", green: "#9be08a" },
};
const hexMix = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
function applyTheme(r) {
  const T = Object.assign({}, ...THEME_KEYS.map(([k, , d]) => ({ [k]: d })), SET.theme || {});
  const v = (n, x) => r.setProperty(n, x);
  v("--bg", T.bg); v("--panel", T.panel); v("--panel2", hexMix(T.panel, "#ffffff", 0.045)); v("--panel3", hexMix(T.panel, "#ffffff", 0.09));
  v("--text", T.text); v("--muted", T.muted); v("--faint", hexMix(T.muted, T.bg, 0.45)); v("--line", T.line); v("--line2", hexMix(T.line, "#ffffff", 0.12)); v("--green", T.green);
  v("--mb-bg", T.bg); v("--mb-panel", T.panel); v("--mb-panel-2", hexMix(T.panel, "#ffffff", 0.045)); v("--mb-line", T.line); v("--mb-line-strong", hexMix(T.line, "#ffffff", 0.12));
  v("--mb-text", T.text); v("--mb-muted", T.muted); v("--mb-faint", hexMix(T.muted, T.bg, 0.45)); v("--mb-green", T.green);
  v("--r", (SET.radius ?? 10) + "px");
  document.documentElement.style.fontSize = (SET.fontSize || 14) + "px";
  document.body.classList.toggle("no-rail-labels", SET.railLabels === false);
  document.body.classList.toggle("no-tabs", SET.showTabs === false);
  document.getElementById("app").classList.toggle("force-noright", SET.showRight === false);
  document.querySelectorAll("#rail .rb").forEach((b) => { b.style.display = (SET.hiddenRail || []).includes(b.dataset.v) ? "none" : ""; });
  let st = document.getElementById("user-css"); if (!st) { st = document.createElement("style"); st.id = "user-css"; document.head.append(st); }
  if (st.textContent !== (SET.customCss || "")) st.textContent = SET.customCss || "";
}
function applySettings() {
  const a = SET.accent === "custom" && /^#[0-9a-f]{6}$/i.test(SET.accentHex || "") ? [SET.accentHex, [1, 3, 5].map((i) => parseInt(SET.accentHex.slice(i, i + 2), 16)).join(",")] : ACCENTS[SET.accent] || ACCENTS.amber, r = document.documentElement.style;
  r.setProperty("--acc", a[0]); r.setProperty("--acc2", a[0]); r.setProperty("--acc-rgb", a[1]);
  r.setProperty("--text-accent", a[0]); r.setProperty("--interactive-accent", a[0]); r.setProperty("--mb-accent", a[0]); r.setProperty("--accent", a[0]);
  r.setProperty("--editor-font", SET.editorFont + "px");
  r.setProperty("--editor-ff", ED_FONTS[SET.editorFamily] || ED_FONTS.mono);
  r.setProperty("--editor-lh", String(SET.lineHeight));
  r.setProperty("--read-w", SET.readWidth ? SET.readWidth + "px" : "100%");
  r.setProperty("--ui-font", UI_FONTS[SET.uiFont] || UI_FONTS.system);
  applyTheme(r);
  document.body.style.zoom = String(SET.scale / 100);
  document.body.classList.toggle("anim-off", SET.anim === "off");
  document.body.classList.toggle("anim-reduced", SET.anim === "reduced");
  document.body.classList.toggle("compact", SET.density === "compact");
  document.body.classList.toggle("no-status", !SET.showStatus);
  const mm = document.getElementById("memmeter"); if (mm) mm.style.display = SET.showMem ? "" : "none";
  window.__SB_PR = SET.brainPR === "low" ? 1 : SET.brainPR === "high" ? 2 : 1.25;
  window.__SB_LOW = SET.brainPR === "low";
}
function saveSet() { keep("sb-settings", SET); applySettings(); }
applySettings();

// ---- rebindable hotkeys ----
const KEYS_DEFAULT = { switcher: "ctrl+o", palette: "ctrl+k", search: "ctrl+shift+f", brain: "ctrl+g", chat: "ctrl+j", dash: "ctrl+2", notes: "ctrl+1", settings: "ctrl+,", edit: "ctrl+e", newnote: "ctrl+n", save: "ctrl+s", closetab: "ctrl+w", fullscreen: "f11", openvault: "ctrl+shift+o", newtab: "ctrl+t" };
const KEYMAP = Object.assign({}, KEYS_DEFAULT, store("sb-keys", {}));
const comboOf = (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase(); if (["control", "shift", "alt", "meta"].includes(k)) return ""; return (e.ctrlKey || e.metaKey ? "ctrl+" : "") + (e.shiftKey && e.key.length > 1 ? "shift+" : e.shiftKey ? "shift+" : "") + (e.altKey ? "alt+" : "") + k; };
const ACTIONS = {
  switcher: ["Jump to a note", () => openSwitcher()], palette: ["Command palette", () => openSwitcher(">")], search: ["Search every note", () => showPanel("search")],
  brain: ["Brain (3D graph), toggle", () => setView(S.view === "brain" ? "notes" : "brain")], chat: ["Ask AI, toggle", () => setView(S.view === "chat" ? "notes" : "chat")],
  dash: ["Dashboard", () => setView("dash")], notes: ["Notes", () => setView("notes")], settings: ["Settings", () => setView("settings")],
  edit: ["Toggle edit and reading view", () => toggleMode()], newnote: ["New note", () => $("#btn-new").click()], save: ["Save now", () => flush()],
  newtab: ["New tab", () => newTab()], closetab: ["Close tab", () => { if (S.view === "notes" && S.active >= 0) closeTab(S.active); }], fullscreen: ["Fullscreen", () => toggleFs()], openvault: ["Open another vault", () => sb.vaultPick()],
};
let capturing = null;
window.addEventListener("keydown", (e) => {
  if (capturing) {
    e.preventDefault(); e.stopPropagation();
    if (e.key === "Escape") { capturing(null); return; }
    const c = comboOf(e); if (c) capturing(c);
    return;
  }
  if (e.key === "Escape") { closeSwitcher(); return; }
  const c = comboOf(e); if (!c) return;
  const id = Object.keys(KEYMAP).find((k) => KEYMAP[k] === c);
  if (id && ACTIONS[id]) { e.preventDefault(); ACTIONS[id][1](); }
}, true);

const tpl = (name) => (SET.template || "# {{title}}\n\n").replace(/\{\{title\}\}/g, name).replace(/\{\{date\}\}/g, new Date().toISOString().slice(0, 10)).replace(/\{\{time\}\}/g, new Date().toTimeString().slice(0, 5));

// ---- tab restore ----
function saveTabs() { if (!SET.restoreTabs || !S.vault) return; keep("sb-tabs", { vault: S.vault.dir, paths: S.tabs.filter((t) => !t.img && !t.blank).map((t) => t.path), active: S.tabs[S.active] && !S.tabs[S.active].blank ? S.tabs[S.active].path : null }); }

// ---- builders ----
const SECTIONS = [["general", "General"], ["appearance", "Appearance"], ["customize", "Customize"], ["editor", "Editor"], ["hotkeys", "Hotkeys"], ["plugins", "Plugins"], ["community", "Community"], ["agents", "Agent access"], ["about", "About"]];
let setSection = "general";
const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
function row(title, desc, control) { const r = mk("div", "srow"); r.append(mk("div", "sinfo", `<b>${esc(title)}</b>${desc ? `<small>${esc(desc)}</small>` : ""}`), control); return r; }
function group(title) { return mk("h3", "sgroup", esc(title)); }
function btn(label, onclick, cls) { const b = mk("button", cls || "", esc(label)); b.onclick = onclick; return b; }
function selectCtl(value, opts, onChange) { const s = mk("select"); for (const [v, l] of opts) { const o = mk("option"); o.value = v; o.textContent = l; s.append(o); } s.value = String(value); s.onchange = () => onChange(s.value); return s; }
function numberCtl(value, min, max, step, onChange) { const i = mk("input"); i.type = "number"; i.min = min; i.max = max; i.step = step; i.value = value; i.style.width = "96px"; i.onchange = () => onChange(Math.max(min, Math.min(max, Number(i.value) || min))); return i; }
function textCtl(value, placeholder, onChange, wide) { const i = mk("input"); i.value = value || ""; i.placeholder = placeholder || ""; i.style.cssText = `width:${wide ? 300 : 200}px;padding:7px 10px`; i.onchange = () => onChange(i.value); return i; }
function areaCtl(value, placeholder, rows, onChange) { const t = mk("textarea"); t.rows = rows || 3; t.value = value || ""; t.placeholder = placeholder || ""; t.style.cssText = "width:320px;padding:8px 10px;border-radius:9px;resize:vertical"; t.onchange = () => onChange(t.value); return t; }
function toggleCtl(on, onChange) { const l = mk("label", "sw sw-inline", `<input type="checkbox" ${on ? "checked" : ""}><i></i>`); l.querySelector("input").onchange = (e) => onChange(e.target.checked); return l; }
const listOf = (s) => String(s).split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
const setCfg = async (patch) => { await sb.cfg.set(patch); };

async function renderSettings(section) {
  if (section) setSection = section;
  const page = $("#settings-page"); page.innerHTML = "";
  const nav = mk("nav", "snav"); nav.append(mk("h3", "", "Settings"));
  for (const [id, label] of SECTIONS) { const b = mk("button", "snav-b" + (id === setSection ? " on" : ""), esc(label)); b.onclick = () => renderSettings(id); nav.append(b); }
  const body = mk("div", "sbody"); page.append(nav, body);
  body.append(mk("h2", "", esc(SECTIONS.find((s) => s[0] === setSection)[1])));
  await SECTION_RENDER[setSection](body);
}

const SECTION_RENDER = {
  async general(b) {
    const cfg = await sb.cfg.get();
    b.append(group("Vault"));
    b.append(row("Current vault", S.vault ? S.vault.dir : "No vault open", btn("Open another vault", () => sb.vaultPick())));
    b.append(row("Open the last vault on start", "Turn off to always start on the welcome screen.", toggleCtl(cfg.autoOpen !== false, (v) => setCfg({ autoOpen: v }))));
    b.append(row("Restore open tabs", "Reopen the notes that were open when you closed the app.", toggleCtl(SET.restoreTabs, (v) => { SET.restoreTabs = v; saveSet(); })));
    b.append(row("Start on", "The view SecondBrain opens to.", selectCtl(SET.startView, [["home", "Home"], ["notes", "Notes"], ["dash", "Dashboard"], ["universe", "Universe"], ["brain", "Graph"], ["chat", "Ask AI"]], (v) => { SET.startView = v; saveSet(); })));
    b.append(group("Indexing"));
    b.append(row("Skip folders that hold no notes", "Folders of images, models or exports are remembered and skipped, so big vaults open in seconds. Turn off to scan everything every time.", toggleCtl(cfg.skipEmpty !== false, (v) => { setCfg({ skipEmpty: v }); toast("Applies on the next re-scan"); })));
    b.append(row("Never index these folders", "One folder per line or comma separated (e.g. Archive, Templates/private). Notes inside are not searchable, not in the graph, and invisible to agents.", areaCtl((cfg.excludeDirs || []).join("\n"), "Archive\nprivate", 3, (v) => { setCfg({ excludeDirs: listOf(v) }); toast("Re-scan to apply"); })));
    b.append(row("Re-scan now", "Rebuild the note index. Shift-click for a full scan that re-checks note-free folders.", btn("Re-scan", (e) => { sb.indexStart(!!e.shiftKey); toast("Re-scanning..."); })));
    if (S.info.recent && S.info.recent.length) { const rv = mk("div", "srecent", "<small>Recent vaults</small>"); for (const d of S.info.recent) rv.append(btn(d, () => { sb.vaultOpen(d); setView("notes"); })); b.append(rv); }
  },
  async appearance(b) {
    b.append(group("Colour and motion"));
    const sw = mk("div", "swatches");
    for (const [name, [hex]] of Object.entries(ACCENTS)) { const d = mk("button", "swatch" + (SET.accent === name ? " on" : ""), ""); d.style.background = hex; d.title = name; d.onclick = () => { SET.accent = name; saveSet(); renderSettings(); }; sw.append(d); }
    const wheelBtn = mk("button", "swatch wheel" + (SET.accent === "custom" ? " on" : ""), ""); wheelBtn.title = "Pick any colour";
    if (SET.accent === "custom") wheelBtn.style.setProperty("--cur", SET.accentHex);
    wheelBtn.onclick = (e) => { e.stopPropagation(); openWheel(wheelBtn, SET.accentHex || ACCENTS[SET.accent]?.[0] || "#e9a04b", (hex) => { SET.accent = "custom"; SET.accentHex = hex; saveSet(); applySettings(); wheelBtn.style.setProperty("--cur", hex); sw.querySelectorAll(".swatch:not(.wheel)").forEach((x) => x.classList.remove("on")); wheelBtn.classList.add("on"); }); };
    sw.append(wheelBtn);
    b.append(row("Accent colour", "Pick a preset or open the colour wheel for any colour. It recolours the whole app, charts included.", sw));
    b.append(row("Animations", "Full is smooth everywhere. Reduced keeps only fades. Off disables all motion.", selectCtl(SET.anim, [["full", "Full"], ["reduced", "Reduced"], ["off", "Off"]], (v) => { SET.anim = v; saveSet(); })));
    b.append(row("Welcome starfield", "The slow star drift on the empty-note screen.", toggleCtl(SET.stars, (v) => { SET.stars = v; saveSet(); })));
    b.append(group("Layout"));
    b.append(row("Interface scale", "Zoom the whole app (percent).", numberCtl(SET.scale, 80, 140, 5, (v) => { SET.scale = v; saveSet(); })));
    b.append(row("Density", "Compact tightens lists, tabs and toolbars.", selectCtl(SET.density, [["comfortable", "Comfortable"], ["compact", "Compact"]], (v) => { SET.density = v; saveSet(); })));
    b.append(row("Interface font", "The font used for menus, lists and panels.", selectCtl(SET.uiFont, [["system", "System"], ["serif", "Serif"], ["mono", "Monospace"], ["rounded", "Rounded"]], (v) => { SET.uiFont = v; saveSet(); })));
    b.append(row("Reading width", "How wide notes are in reading view.", selectCtl(SET.readWidth, [[680, "Narrow"], [840, "Comfortable"], [1100, "Wide"], [0, "Full width"]], (v) => { SET.readWidth = Number(v); saveSet(); })));
    b.append(row("Show memory meter", "The MB figure at the bottom of the left rail.", toggleCtl(SET.showMem, (v) => { SET.showMem = v; saveSet(); })));
    b.append(row("Show status bar", "The bar with note counts, token savings and plugin status.", toggleCtl(SET.showStatus, (v) => { SET.showStatus = v; saveSet(); })));
    b.append(row("Panel sizes", "Reset the file panel and backlinks panel to their default widths.", btn("Reset sizes", () => { LAY.side = 286; LAY.right = 270; applyLayout(); keep("sb-layout", LAY); toast("Panel sizes reset"); })));
    b.append(group("Brain (3D graph)"));
    let bo = {}; try { bo = JSON.parse(localStorage.getItem("secondbrain-3d-options") || "{}"); } catch { /* none */ }
    const saveBo = (k, v) => { bo[k] = v; try { localStorage.setItem("secondbrain-3d-options", JSON.stringify(bo)); } catch { /* ignore */ } };
    b.append(row("Default form", "The shape the graph opens in.", selectCtl(bo.layout || "blackhole", [["blackhole", "Black hole"], ["brain", "Brain"], ["galaxy", "Galaxy"], ["solar", "Solar system"], ["human", "Anatomy"], ["helix", "DNA helix"], ["globe", "Globe"]], (v) => saveBo("layout", v))));
    b.append(row("Default theme", "Colours of the graph.", selectCtl(bo.palette || "aurora", [["aurora", "Aurora"], ["ember", "Ember"], ["ice", "Ice"], ["synthwave", "Synthwave"], ["classic", "Classic"], ["vascular", "Vascular"], ["mono", "Mono"]], (v) => saveBo("palette", v))));
    b.append(row("Graphics quality", "Low turns off the glow pass and uses the least GPU memory (about 150 MB less). Balanced is the default. High is sharper on big screens.", selectCtl(SET.brainPR, [["low", "Low"], ["auto", "Balanced"], ["high", "High"]], (v) => { SET.brainPR = v; saveSet(); toast("Applies next time the Brain opens"); })));
    b.append(row("Open Brain", "", btn("Open Brain", () => setView("brain"))));
  },
  async customize(b) {
    b.append(group("Theme presets"));
    const pr = mk("div", "presets");
    for (const [name, vals] of Object.entries(PRESETS)) { const d = mk("button", "preset", ""); const T = Object.assign({}, ...THEME_KEYS.map(([k, , df]) => ({ [k]: df })), vals); d.innerHTML = `<i style="background:${T.bg}"></i><i style="background:${T.panel}"></i><i style="background:${T.text}"></i><span>${esc(name)}</span>`; d.onclick = () => { SET.theme = { ...vals }; saveSet(); renderSettings("customize"); }; pr.append(d); }
    b.append(pr);
    b.append(group("Colours (click a swatch for the colour wheel)"));
    const T = Object.assign({}, ...THEME_KEYS.map(([k, , df]) => ({ [k]: df })), SET.theme || {});
    for (const [k, label, df] of THEME_KEYS) {
      const sw = mk("button", "swatch big", ""); sw.style.background = T[k]; sw.title = T[k];
      sw.onclick = (e) => { e.stopPropagation(); openWheel(sw, T[k], (hex) => { SET.theme = { ...(SET.theme || {}), [k]: hex }; T[k] = hex; sw.style.background = hex; saveSet(); }); };
      const reset = btn("Reset", () => { const t = { ...(SET.theme || {}) }; delete t[k]; SET.theme = t; saveSet(); renderSettings("customize"); });
      const box = mk("div", "ctl-row"); box.append(sw, reset);
      b.append(row(label, "Default " + df, box));
    }
    b.append(group("Shape and size"));
    b.append(row("Corner roundness", "0 is sharp, 24 is very round.", numberCtl(SET.radius, 0, 24, 1, (v) => { SET.radius = v; saveSet(); })));
    b.append(row("Text size", "Base interface text size in pixels (everything scales with it).", numberCtl(SET.fontSize, 11, 20, 1, (v) => { SET.fontSize = v; saveSet(); })));
    b.append(group("What shows"));
    b.append(row("Rail labels", "The names under the left icons.", toggleCtl(SET.railLabels !== false, (v) => { SET.railLabels = v; saveSet(); })));
    b.append(row("Backlinks panel", "The right panel in Notes.", toggleCtl(SET.showRight !== false, (v) => { SET.showRight = v; saveSet(); })));
    b.append(row("Tab bar", "The note tabs above the editor.", toggleCtl(SET.showTabs !== false, (v) => { SET.showTabs = v; saveSet(); })));
    const rails = [["home", "Home"], ["notes", "Notes"], ["search", "Search"], ["dash", "Dashboard"], ["universe", "Universe"], ["brain", "Graph"], ["chat", "Ask AI"]];
    for (const [id, label] of rails) b.append(row("Show " + label + " in the rail", "", toggleCtl(!(SET.hiddenRail || []).includes(id), (v) => { const h = new Set(SET.hiddenRail || []); if (v) h.delete(id); else h.add(id); SET.hiddenRail = [...h]; saveSet(); })));
    b.append(group("Custom CSS"));
    const ta = mk("textarea"); ta.rows = 9; ta.spellcheck = false; ta.value = SET.customCss || ""; ta.placeholder = "/* Change anything. Example:\n#rail { width: 64px; }\n.node { font-size: 13px; }\nbutton { text-transform: uppercase; } */";
    ta.style.cssText = "width:100%;padding:10px 12px;border-radius:10px;font:12.5px/1.5 ui-monospace,Consolas,monospace;resize:vertical"; let t0 = 0;
    ta.oninput = () => { clearTimeout(t0); t0 = setTimeout(() => { SET.customCss = ta.value; saveSet(); }, 250); };
    const wrap = mk("div", "css-wrap"); wrap.append(mk("small", "", "Applies live. Every part of the app can be restyled. Clear the box to undo."), ta); b.append(wrap);
    b.append(group("Share your theme"));
    const shareRow = mk("div", "ctl-row");
    shareRow.append(btn("Export theme", () => { const blob = new Blob([JSON.stringify({ secondbrainTheme: 1, accent: SET.accent, accentHex: SET.accentHex, theme: SET.theme, radius: SET.radius, fontSize: SET.fontSize, customCss: SET.customCss }, null, 2)], { type: "application/json" }); const x = mk("a"); x.href = URL.createObjectURL(blob); x.download = "secondbrain-theme.json"; x.click(); }),
      btn("Import theme", () => { const inp = mk("input"); inp.type = "file"; inp.accept = ".json"; inp.onchange = async () => { try { const j = JSON.parse(await inp.files[0].text()); if (!j.secondbrainTheme) throw new Error("not a SecondBrain theme file"); for (const k of ["accent", "accentHex", "theme", "radius", "fontSize", "customCss"]) if (j[k] !== undefined) SET[k] = j[k]; saveSet(); renderSettings("customize"); toast("Theme imported"); } catch (e) { toast("Could not import: " + e.message, 4000); } }; inp.click(); }),
      btn("Reset all customization", () => { if (!confirm("Reset colours, shape, rail and custom CSS?")) return; Object.assign(SET, { theme: {}, radius: 10, fontSize: 14, railLabels: true, hiddenRail: [], showRight: true, showTabs: true, customCss: "", accent: "amber" }); saveSet(); renderSettings("customize"); }));
    b.append(row("Theme file", "Save your look to a .json file to back it up or share it.", shareRow));
  },
  async editor(b) {
    b.append(group("Text"));
    b.append(row("Font size", "Editor text size in pixels.", numberCtl(SET.editorFont, 11, 28, 1, (v) => { SET.editorFont = v; saveSet(); })));
    b.append(row("Font", "", selectCtl(SET.editorFamily, [["mono", "Monospace"], ["sans", "Sans-serif"], ["serif", "Serif"]], (v) => { SET.editorFamily = v; saveSet(); })));
    b.append(row("Line height", "Space between lines (1.2 to 2.2).", numberCtl(SET.lineHeight, 1.2, 2.2, 0.05, (v) => { SET.lineHeight = v; saveSet(); })));
    b.append(row("Spellcheck", "Underline misspelled words while editing.", toggleCtl(SET.spellcheck, (v) => { SET.spellcheck = v; saveSet(); })));
    b.append(row("Tab key inserts", "Spaces per Tab press (Shift+Tab removes them).", numberCtl(SET.tabSize, 1, 8, 1, (v) => { SET.tabSize = v; saveSet(); })));
    b.append(group("Saving and opening"));
    b.append(row("Autosave delay", "Milliseconds after you stop typing before a note is saved.", numberCtl(SET.autosave, 200, 10000, 100, (v) => { SET.autosave = v; saveSet(); })));
    b.append(row("Open notes in", "Reading view renders markdown; Edit shows the source.", selectCtl(SET.startMode, [["read", "Reading view"], ["edit", "Edit view"]], (v) => { SET.startMode = v; saveSet(); })));
    b.append(group("New notes"));
    b.append(row("Folder for new notes", "Leave empty to create next to the open note.", textCtl(SET.newNoteFolder, "e.g. Inbox", (v) => { SET.newNoteFolder = v.trim().replace(/^\/+|\/+$/g, ""); saveSet(); })));
    b.append(row("Template", "Variables: {{title}}, {{date}}, {{time}}.", areaCtl(SET.template, "# {{title}}\n\nCreated {{date}}", 4, (v) => { SET.template = v; saveSet(); })));
  },
  async hotkeys(b) {
    b.append(mk("p", "sdesc", "Click Change, then press the new shortcut. Esc cancels."));
    const t = mk("div", "ktable");
    for (const id of Object.keys(ACTIONS)) {
      const r = mk("div", "krow2"); const kd = mk("kbd", "", esc(KEYMAP[id].replace(/\+/g, " + "))); const label = mk("span", "", esc(ACTIONS[id][0]));
      const ch = btn("Change", () => {
        kd.textContent = "press keys..."; kd.classList.add("cap");
        capturing = (c) => {
          capturing = null; kd.classList.remove("cap");
          if (!c) { kd.textContent = KEYMAP[id].replace(/\+/g, " + "); return; }
          const clash = Object.keys(KEYMAP).find((k) => k !== id && KEYMAP[k] === c);
          if (clash) { toast(`${c} is already used by "${ACTIONS[clash][0]}"`); kd.textContent = KEYMAP[id].replace(/\+/g, " + "); return; }
          KEYMAP[id] = c; keep("sb-keys", KEYMAP); kd.textContent = c.replace(/\+/g, " + ");
        };
      });
      r.append(label, kd, ch); t.append(r);
    }
    b.append(t, btn("Reset all hotkeys", () => { Object.assign(KEYMAP, KEYS_DEFAULT); keep("sb-keys", KEYMAP); renderSettings("hotkeys"); }));
    b.append(mk("p", "sdesc", "Always available: Esc (close palette, leave fullscreen), 1 to 0 and / inside Brain. Plugin commands appear in the command palette."));
  },
  async plugins(b) {
    const list = await sb.plugins.list();
    b.append(mk("p", "sdesc", "Plugins add commands, views, AI providers and markdown features. Plugins you install or generate are off until you switch them on, because a plugin runs with the same access as the app. Read the code first."));
    const top = mk("div", "ctl"); top.append(btn("Open plugins folder", () => sb.plugins.folder()), btn("Reload list", () => renderSettings("plugins")), btn("Turn all plugins off", async () => { for (const p of list) if (p.enabled) { await sb.plugins.enable(p.id, false); await host.deactivate(p.id); } renderSettings("plugins"); }));
    b.append(top);
    b.append(row("Safe mode", "Start SecondBrain without loading any plugin (use if a plugin misbehaves). Applies on the next start.", toggleCtl(SET.safeMode, (v) => { SET.safeMode = v; saveSet(); })));
    const grid = mk("div", "pp-grid"); b.append(grid);
    if (!list.length) grid.append(mk("div", "more", "No plugins found."));
    for (const p of list) {
      const c = mk("div", "pp-card" + (p.enabled ? " on" : "")), err = p.error || host.error(p.id);
      c.innerHTML = `<div class="pp-top"><b>${esc(p.name)}</b><span class="pp-ver">v${esc(p.version)}</span><span class="pp-src">${esc(p.source)}</span></div><p>${esc(p.description || "No description.")}</p>${p.author ? `<small>by ${esc(p.author)}</small>` : ""}${err ? `<div class="pp-err">${esc(err)}</div>` : ""}`;
      const sw = toggleCtl(p.enabled, async (on) => { await sb.plugins.enable(p.id, on); if (on) await host.activate(p); else await host.deactivate(p.id); renderSettings("plugins"); });
      sw.classList.remove("sw-inline"); if (p.error) sw.querySelector("input").disabled = true;
      c.append(sw);
      if (p.source === "user") { const rm = btn("Remove", async () => { if (!confirm(`Remove ${p.name}? This deletes its folder.`)) return; await host.deactivate(p.id); await sb.plugins.remove(p.id); renderSettings("plugins"); }); rm.style.cssText = "margin-top:10px;padding:2px 10px;font-size:12px"; c.append(rm); }
      grid.append(c);
    }
    const card = mk("div", "pp-builder");
    card.innerHTML = `<h3>Make a plugin with your AI</h3><p>Describe what you want. Your AI writes the plugin, it lands in your plugins folder switched off, and you review and enable it here.</p>`;
    const ta = mk("textarea"); ta.rows = 3; ta.placeholder = "e.g. Add a command that creates a weekly review note listing every note I edited in the last 7 days";
    const ctl = mk("div", "ctl"); const prov = selectCtl("codex", [["codex", "Codex (CLI)"], ["claude", "Claude (CLI)"]], () => {});
    const go = mk("button", "primary", "Generate plugin"), copy = mk("button", "", "Copy prompt for any AI"), out = mk("div", "pp-out");
    ctl.append(prov, go, copy); card.append(ta, ctl, out); b.append(card);
    copy.onclick = async () => { navigator.clipboard.writeText(await sb.plugins.prompt(ta.value.trim())); toast("Prompt copied. Paste it into any AI, then save its two code blocks as manifest.json and main.js in a new folder inside the plugins folder.", 6000); };
    go.onclick = async () => {
      go.disabled = true; go.textContent = "Writing the plugin..."; out.innerHTML = '<div class="think"><i></i><span>Your AI is writing it. This takes 20 to 60 seconds.</span></div>';
      const r = await sb.plugins.build({ description: ta.value, provider: prov.value });
      go.disabled = false; go.textContent = "Generate plugin";
      if (!r.ok) { out.innerHTML = `<div class="pp-err">${esc(r.error)}</div>`; return; }
      out.innerHTML = `<div class="pp-ok">Saved <b>${esc(r.manifest.name)}</b> to <code>${esc(r.dir)}</code>. Read the code, then switch it on in the list above.</div><pre class="pp-code">${esc(r.main)}</pre>`;
      toast("Plugin created: " + r.manifest.name);
    };
  },
  async community(b) {
    b.append(mk("p", "sdesc", "Browse plugins shared by other people, install one from a file or link, or share your own. Every install is saved switched off so you can read the code first, and registry installs are checked against a sha256 fingerprint."));
    const reg = await sb.community.registry();
    const bar = mk("div", "ctl"), urlIn = mk("input"); urlIn.placeholder = "Registry address (https://...registry.json). Empty = the included examples."; urlIn.value = reg.url || ""; urlIn.style.cssText = "flex:1;min-width:280px;padding:7px 10px";
    bar.append(urlIn, btn("Use this registry", async () => { await sb.community.setRegistry(urlIn.value); renderSettings("community"); })); b.append(bar);
    const installed = new Set((await sb.plugins.list()).map((p) => p.id));
    const search = mk("input"); search.placeholder = "Search community plugins"; search.style.cssText = "width:100%;margin:12px 0;padding:8px 12px";
    const grid = mk("div", "pp-grid"); b.append(search, grid);
    const draw = () => {
      grid.innerHTML = ""; const q = search.value.trim().toLowerCase();
      if (!reg.ok) { grid.append(mk("div", "pp-err", esc(reg.error))); return; }
      const list = reg.plugins.filter((p) => !q || (p.name + " " + p.description + " " + p.tags.join(" ") + " " + p.author).toLowerCase().includes(q));
      if (!list.length) grid.append(mk("div", "more", reg.plugins.length ? "No match." : "This registry has no plugins yet."));
      for (const p of list) {
        const have = installed.has(p.id);
        const c = mk("div", "pp-card", `<div class="pp-top"><b>${esc(p.name)}</b><span class="pp-ver">v${esc(p.version)}</span></div><p>${esc(p.description)}</p><small>${p.author ? "by " + esc(p.author) : ""}${p.tags.length ? " &middot; " + p.tags.map(esc).join(", ") : ""}</small>`);
        const ib = mk("button", have ? "" : "primary", have ? "Installed" : "Install"); ib.style.cssText = "position:absolute;top:12px;right:12px"; ib.disabled = have;
        ib.onclick = async () => { ib.disabled = true; ib.textContent = "Installing..."; const r = await sb.community.install(p, reg.source); if (!r.ok) { toast(r.error, 6000); ib.disabled = false; ib.textContent = "Install"; return; } toast(`Installed ${r.name}. Switch it on in Plugins after reading the code.`, 5000); renderSettings("community"); };
        c.append(ib); grid.append(c);
      }
    };
    search.oninput = draw; draw();
    const ok = (what) => !SET.askInstall || confirm(`Install a plugin from ${what}? Plugins run with the same access as the app. Only continue if you trust the author. It will be saved switched off.`);
    const other = mk("div", "pp-builder"); other.innerHTML = "<h3>Install from a file or link</h3><p>Got a .sbplugin file or a link to one? Only install plugins from people you trust.</p>";
    const oc = mk("div", "ctl"), link = mk("input"); link.placeholder = "https://.../plugin.sbplugin"; link.style.cssText = "flex:1;min-width:240px;padding:7px 10px";
    oc.append(btn("Choose file...", async () => { if (!ok("a file")) return; const r = await sb.community.installFile(); if (r.cancelled) return; if (!r.ok) return toast(r.error, 6000); toast("Installed " + r.name, 4000); renderSettings("plugins"); }), link, btn("Install from link", async () => { if (!link.value.trim() || !ok("this link")) return; const r = await sb.community.installUrl(link.value); if (!r.ok) return toast(r.error, 6000); toast("Installed " + r.name, 4000); renderSettings("plugins"); }));
    other.append(oc); b.append(other);
    b.append(row("Ask before installing", "Show a trust warning before installing from a file or link.", toggleCtl(SET.askInstall, (v) => { SET.askInstall = v; saveSet(); })));
    const pub = mk("div", "pp-builder"); pub.innerHTML = "<h3>Share your plugin</h3><p>Export one of your plugins as a single .sbplugin file. Host it anywhere over https (a GitHub release works), then add the registry entry below to a registry so others can find it. See docs/COMMUNITY.md.</p>";
    const pc = mk("div", "ctl"), mine = await sb.community.mine(); const sel = selectCtl(mine[0] || "", mine.length ? mine.map((x) => [x, x]) : [["", "(no plugins of your own yet)"]], () => {});
    const out = mk("div", "pp-out");
    pc.append(sel, btn("Export .sbplugin", async () => {
      if (!sel.value) return toast("Install or create a plugin first (Settings > Plugins).");
      const r = await sb.community.export(sel.value); if (r.cancelled) return; if (!r.ok) return toast(r.error, 6000);
      const entry = JSON.stringify(r.entry, null, 2); out.innerHTML = `<div class="pp-ok">Saved <code>${esc(r.file)}</code>. Add this entry to your registry (set <b>bundle</b> to where you host the file):</div><pre class="pp-code">${esc(entry)}</pre>`;
      out.append(btn("Copy entry", () => { navigator.clipboard.writeText(entry); toast("Registry entry copied"); }));
    }, "primary"));
    pub.append(pc, out); b.append(pub);
  },
  async agents(b) {
    const ag = await sb.agent.info(), cfg = await sb.cfg.get();
    const perms = Object.assign({ write: true, drive: true, say: true }, cfg.agentPerms);
    b.append(mk("p", "sdesc", "SecondBrain exists to save tokens: agents ask for a compact map and the passages they need instead of opening whole files. Works with any AI that supports MCP, plus a CLI and an HTTP API."));
    const st = (await sb.stats.get()) || { total: { calls: 0, served: 0, naive: 0, saved: 0 }, today: { calls: 0, saved: 0 }, byAgent: {} };
    const tbl = mk("div", "stats");
    tbl.innerHTML = `<div class="st-big"><b>~${fmtTok(st.total.saved)}</b><span>tokens saved (estimate)</span></div><div class="st-big"><b>${fmtTok(st.today.saved)}</b><span>saved today</span></div><div class="st-big"><b>${st.total.calls.toLocaleString()}</b><span>agent requests</span></div><p class="sdesc" style="grid-column:1/-1">Saved = what the AI would have spent opening the matching notes whole, minus what SecondBrain returned (about 4 characters per token). ${Object.entries(st.byAgent).map(([k, v]) => `${esc(k)}: ${fmtTok(v.saved)}`).join(" &middot; ")}</p>`;
    b.append(tbl, row("Reset the counters", "Starts the savings count from zero.", btn("Reset", async () => { await sb.stats.reset(); renderSettings("agents"); })));
    b.append(group("What agents may do"));
    b.append(row("Allow agents to control the app", "Master switch for everything that needs the token.", toggleCtl(ag.enabled, (on) => sb.agent.enable(on))));
    b.append(row("Write and edit notes", "write_note, append_to_note, replace_in_note.", toggleCtl(perms.write, (v) => setCfg({ agentPerms: { ...perms, write: v } }))));
    b.append(row("Open notes, switch views, run commands", "open_note, show_view, run_command, app_state.", toggleCtl(perms.drive, (v) => setCfg({ agentPerms: { ...perms, drive: v } }))));
    b.append(row("Post messages in the chat", "say_in_app.", toggleCtl(perms.say, (v) => setCfg({ agentPerms: { ...perms, say: v } }))));
    b.append(row("Folders hidden from agents", "One per line. Notes inside cannot be searched, read, linked or written by any agent. You still see them.", areaCtl((cfg.hiddenFolders || []).join("\n"), "Journal\nPrivate", 3, (v) => setCfg({ hiddenFolders: listOf(v) }))));
    b.append(group("Saving tokens"));
    b.append(row("Default context budget", "Tokens get_context may use when the agent does not ask for a size.", numberCtl(cfg.defaultContextTokens || 2500, 300, 12000, 100, (v) => setCfg({ defaultContextTokens: v }))));
    b.append(row("Never resend unchanged notes", "Within one agent session, a note already sent and unchanged comes back as a one-line stub.", toggleCtl(cfg.dedupe !== false, (v) => setCfg({ dedupe: v }))));
    b.append(group("Seeing the AI work"));
    b.append(row("Follow the AI in the graph", "The Brain view flies to the notes an AI reads.", toggleCtl(S.follow, (on) => { S.follow = on; keep("sb-follow", on); })));
    b.append(row("Show a notice when an agent posts", "A small toast when an agent speaks through say_in_app.", toggleCtl(SET.toastAgent, (v) => { SET.toastAgent = v; saveSet(); })));
    b.append(row("Activity feed", "Clear the list of recent agent reads in the side panel.", btn("Clear", () => { S.activity = []; drawActivity(); toast("Cleared"); })));
    b.append(group("Connection"));
    b.append(row("API port", "Where the local API listens. Takes effect after restarting SecondBrain.", numberCtl(ag.port, 1024, 65535, 1, (v) => { setCfg({ apiPort: v }); toast("Restart SecondBrain to use port " + v); })));
    b.append(row("Agent token", "Needed for writing and controlling. Regenerating signs out every agent until they read the new one.", btn("Regenerate token", async () => { if (!confirm("Regenerate the agent token? Agents will need to read the new token file.")) return; await sb.agent.regen(); toast("New token created"); })));
    const mcpCfg = JSON.stringify({ mcpServers: { secondbrain: { command: "node", args: [ag.mcp] } } }, null, 2);
    const pre = mk("pre", "pp-code"); pre.textContent = mcpCfg;
    const rb = mk("div", "ctl"); rb.append(btn("Copy MCP config", () => { navigator.clipboard.writeText(mcpCfg); toast("MCP config copied"); }), btn("Copy skill path", () => { navigator.clipboard.writeText(ag.skill); toast("Skill path copied"); }));
    b.append(pre, rb, mk("p", "sdesc", `Token file: <code>${esc(ag.tokenFile)}</code><br>API: <code>http://127.0.0.1:${ag.port}</code><br>CLI: <code>node ${esc(ag.cli)}</code>`));
  },
  async about(b) {
    const p = await sb.paths();
    b.append(mk("p", "sdesc", `SecondBrain ${esc(S.info.version)}<br>A fast markdown vault app that makes AI use fewer tokens: 3D brain graph, dashboard, AI chat and plugins.`));
    b.append(group("Updates"));
    const us = UPD.s || {}; const stateText = us.available ? "Version " + us.latest + " is available." : us.latest ? "You are on the latest version." : "Not checked yet.";
    const upRow = mk("div", "ctl-row");
    upRow.append(btn("Check now", async () => { const s = await sb.updates.check(); updateChip(s); toast(s.error ? "Could not check: " + s.error : s.available ? "Version " + s.latest + " is available" : "You are up to date", 3500); renderSettings("about"); }), btn("Update log", async () => showUpdateLog("Update log", await sb.updates.changelog())));
    b.append(row("SecondBrain " + S.info.version, stateText, upRow));
    b.append(row("Check automatically", "Looks for new versions on GitHub every 20 minutes and whenever you come back to the app. Installed copies download updates in the background.", toggleCtl((await sb.cfg.get()).autoUpdate !== false, (v) => sb.cfg.set({ autoUpdate: v }))));
    b.append(group("Folders"));
    b.append(row("App data", p.data, btn("Open", () => sb.openPath("data"))));
    b.append(row("Vault", p.vault || "none", btn("Open", () => sb.openPath("vault"))));
    b.append(row("Plugins", p.plugins, btn("Open", () => sb.plugins.folder())));
    b.append(group("Diagnostics"));
    const diag = `SecondBrain ${p.diag.version} | Electron ${p.diag.electron} | Node ${p.diag.node} | ${p.diag.platform} | ${p.diag.notes} notes | index ${(p.diag.indexMs / 1000).toFixed(1)}s | ${($("#memmeter").textContent || "").replace(/\s+/g, " ")}`;
    b.append(row("System info", diag, btn("Copy", () => { navigator.clipboard.writeText(diag); toast("Copied. Paste it into a bug report."); })));
    b.append(group("Settings"));
    b.append(row("Export settings", "Save your appearance, editor and hotkey settings to a file.", btn("Export", () => { const blob = new Blob([JSON.stringify({ settings: SET, keys: KEYMAP }, null, 2)], { type: "application/json" }); const a = mk("a"); a.href = URL.createObjectURL(blob); a.download = "secondbrain-settings.json"; a.click(); })));
    const imp = mk("input"); imp.type = "file"; imp.accept = ".json"; imp.style.display = "none"; imp.onchange = async () => { try { const j = JSON.parse(await imp.files[0].text()); Object.assign(SET, SET_DEFAULTS, j.settings || {}); Object.assign(KEYMAP, KEYS_DEFAULT, j.keys || {}); keep("sb-keys", KEYMAP); saveSet(); toast("Settings imported"); renderSettings("about"); } catch { toast("That file is not a settings export"); } };
    b.append(row("Import settings", "Load a settings file exported earlier.", btn("Import", () => imp.click())), imp);
    b.append(row("Reset all settings", "Back to the defaults (your notes and plugins are not touched).", btn("Reset", () => { if (!confirm("Reset appearance, editor, hotkey and layout settings to the defaults?")) return; Object.assign(SET, SET_DEFAULTS); Object.assign(KEYMAP, KEYS_DEFAULT); LAY.side = 286; LAY.right = 270; keep("sb-keys", KEYMAP); keep("sb-layout", LAY); saveSet(); applyLayout(); renderSettings("about"); toast("Settings reset"); })));
  },
};
function renderPluginsPage() { return renderSettings("plugins"); }

async function loadEnabledPlugins() { if (SET.safeMode) { core.statusRight("safe", "Safe mode: plugins off"); return; } const list = await sb.plugins.list(); for (const p of list) if (p.enabled && !p.error) await host.activate(p); renderPluginsPage; }

// ---------- welcome ----------
function renderWelcome() {
  const w = $("#welcome");
  if (!S.vault) {
    w.innerHTML = `<img src="../../build/logo.png" alt=""><h1>SecondBrain</h1><p>A fast markdown vault with a 3D brain, a dashboard and AI chat.</p><div class="cards one"><button id="w-open"><b>Open a vault</b><small>pick any folder of markdown notes</small></button></div>${(S.info.recent || []).length ? '<p class="more">Recent: ' + S.info.recent.map((d) => `<a class="rv" data-d="${esc(d)}">${esc(d)}</a>`).join(" &middot; ") + "</p>" : ""}`;
    $("#w-open").onclick = () => sb.vaultPick();
    w.querySelectorAll(".rv").forEach((a) => (a.onclick = () => sb.vaultOpen(a.dataset.d)));
    return;
  }
  w.innerHTML = `<img src="../../build/logo.png" alt=""><h1>SecondBrain</h1><p>${esc(S.vault.name)} &middot; ${S.recs.length.toLocaleString()} notes</p>
  <div class="cards"><button data-g="dash"><b>Dashboard</b><small>charts, activity, hubs</small></button><button data-g="brain"><b>Brain</b><small>3D black hole of notes</small></button><button data-g="chat"><b>Ask AI</b><small>chat with your vault</small></button></div>
  <div class="keys"><span><kbd>Ctrl</kbd>+<kbd>O</kbd> jump</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> commands</span><span><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> search</span><span><kbd>Ctrl</kbd>+<kbd>G</kbd> brain</span><span><kbd>Ctrl</kbd>+<kbd>J</kbd> ask AI</span><span><kbd>Ctrl</kbd>+<kbd>E</kbd> edit</span></div>`;
  w.querySelectorAll(".cards button").forEach((b) => (b.onclick = () => setView(b.dataset.g)));
}

// ---------- memory meter ----------
window.addEventListener("beforeunload", () => { flush(); saveTabs(); });
async function mem() { try { const mb = await sb.mem(); $("#memmeter").innerHTML = mb < 1024 ? Math.round(mb) + "<br>MB RAM" : (mb / 1024).toFixed(2) + "<br>GB RAM"; } catch { /* ignore */ } }
setInterval(mem, 8000); mem();

// ---------- starfield (cheap canvas, stops when the welcome screen is hidden) ----------
(function stars() {
  const cv = document.createElement("canvas"); cv.id = "stars"; $("#welcome").before(cv);
  const g = cv.getContext("2d"); let W = 0, H = 0; const pts = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8, p: Math.random() * 6 }));
  new ResizeObserver(() => { W = cv.width = cv.clientWidth; H = cv.height = cv.clientHeight; }).observe(cv);
  let last = 0;
  (function loop(t) {
    requestAnimationFrame(loop);
    if (!SET.stars || S.view !== "notes" || $("#welcome").hidden || document.hidden || t - last < 40) return; // ~25 fps is plenty for a slow drift
    last = t;
    g.clearRect(0, 0, W, H);
    for (const s of pts) { const tw = 0.85 + 0.15 * Math.sin(t / 1800 + s.p); g.fillStyle = `rgba(210,216,235,${0.1 + 0.34 * s.z * tw})`; g.fillRect((s.x * W + t * 0.004 * s.z) % W, s.y * H, s.z * 1.8, s.z * 1.8); }
  })(0);
})();

// ---------- token savings ----------
const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(Math.round(n)));
S.stats = null;
function drawStats(snap) {
  S.stats = snap;
  const saved = snap && snap.today ? snap.today.saved : 0;
  core.statusRight("tokens", snap && snap.today && snap.today.calls ? `~${fmtTok(saved)} tokens saved today` : "");
  const el = $("#act-saved"); if (el) el.textContent = snap && snap.total && snap.total.calls ? `~${fmtTok(snap.total.saved)} tokens saved so far (${fmtTok(snap.total.naive)} would have been read, ${fmtTok(snap.total.served)} served)` : "Agents that ask SecondBrain read only the passages they need.";
}
sb.on("agent:stats", drawStats);

// ---------- agent activity: show where an AI is reading ----------
S.activity = [];
S.follow = store("sb-follow", true);
const VERB = { read: "is reading", search: "searched", write: "wrote" };
let liveT = 0;
function titleOf(p) { return p.split("/").pop().replace(NOTE, ""); }
function ago(t) { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + "s ago" : Math.round(s / 60) + "m ago"; }
function drawActivity() {
  const box = $("#activity"); if (!box) return;
  box.innerHTML = S.activity.length ? "" : '<div class="more">No AI has read the vault yet</div>';
  for (const ev of S.activity.slice(0, 14)) {
    const d = document.createElement("div"); d.className = "act act-" + ev.kind;
    const first = ev.paths[0];
    d.innerHTML = `<i></i><div><b>${esc(ev.who)}</b> ${esc(VERB[ev.kind] || ev.kind)}${ev.q ? " &ldquo;" + esc(ev.q.slice(0, 40)) + "&rdquo;" : ""}${first ? ` <a>${esc(titleOf(first))}${ev.paths.length > 1 ? " +" + (ev.paths.length - 1) : ""}</a>` : ""}<small>${ago(ev.t)}</small></div>`;
    if (first) d.querySelector("a").onclick = () => openPath(first);
    box.append(d);
  }
}
function brainFeed(ev) {
  const host = $("#v-brain"); if (!host.firstChild || !S.brain) return;
  let feed = host.querySelector(".agent-feed");
  if (!feed) {
    feed = document.createElement("div"); feed.className = "agent-feed";
    feed.innerHTML = `<div class="af-head"><span>Agent activity</span><label><input type="checkbox" ${S.follow ? "checked" : ""}> follow</label></div><div class="af-rows"></div>`;
    feed.querySelector("input").onchange = (e) => { S.follow = e.target.checked; keep("sb-follow", S.follow); };
    host.append(feed);
  }
  const row = document.createElement("div"); row.className = "af-row af-" + ev.kind;
  const first = ev.paths[0];
  row.innerHTML = `<i></i><span><b>${esc(ev.who)}</b> ${esc(VERB[ev.kind] || ev.kind)}${first ? " " + esc(titleOf(first)) : ""}${ev.paths.length > 1 ? " +" + (ev.paths.length - 1) : ""}</span>`;
  const rows = feed.querySelector(".af-rows"); rows.prepend(row);
  while (rows.children.length > 4) rows.lastChild.remove();
  feed.style.display = "block"; clearTimeout(feed._t);
  feed._t = setTimeout(() => { feed.style.display = "none"; rows.innerHTML = ""; }, 12000);
}
sb.on("agent:activity", (ev) => {
  S.activity.unshift(ev); S.activity.length = Math.min(S.activity.length, 40);
  drawActivity();
  if (S.view === "universe" && uniH && ev.paths.length) uniH.markAgent(ev.paths);
  if (HUB_VIEWS.has(S.view) && S.brain && S.brain.scene && ev.paths.length) {
    S.brain.scene.markAgent(ev.paths, ev.who, ev.kind);
    if (S.follow && ev.kind !== "search") S.brain.scene.flyToPath(ev.paths[0]);
    brainFeed(ev);
  }
  core.statusRight("agent-live", `\u25CF ${ev.who} ${VERB[ev.kind] || ev.kind}${ev.paths[0] ? ": " + titleOf(ev.paths[0]) : ""}`);
  clearTimeout(liveT); liveT = setTimeout(() => core.statusRight("agent-live", ""), 7000);
  events.emit("agent-activity", ev);
});
setInterval(() => { if (S.activity.length && S.view === "notes") drawActivity(); }, 15000);

// ---------- resizable panels, maximize, fullscreen ----------
const LAY = Object.assign({ side: 286, right: 270 }, store("sb-layout", {}));
const RAIL = 76, MINMAIN = 48;
const clampW = (w, other) => Math.max(0, Math.min(w, innerWidth - RAIL - MINMAIN - other));
function applyLayout() {
  document.documentElement.style.setProperty("--side-w", LAY.side + "px");
  document.documentElement.style.setProperty("--right-w", LAY.right + "px");
}
function rightVisible() { return !$("#app").classList.contains("noright"); }
applyLayout();
function dragHandle(el, which) {
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("drag"); document.body.classList.add("resizing");
    const move = (ev) => {
      if (which === "side") LAY.side = clampW(ev.clientX - RAIL, rightVisible() ? LAY.right : 0);
      else LAY.right = clampW(innerWidth - ev.clientX, LAY.side);
      applyLayout();
    };
    const up = () => { el.classList.remove("drag"); document.body.classList.remove("resizing"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); keep("sb-layout", LAY); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  });
  el.addEventListener("dblclick", () => { if (which === "side") LAY.side = LAY.side < 30 ? 286 : 0; else LAY.right = LAY.right < 30 ? 270 : 0; applyLayout(); keep("sb-layout", LAY); });
}
dragHandle($("#h-side"), "side"); dragHandle($("#h-right"), "right");
let prevSide = 286, prevRight = 270;
$("#side-max").onclick = () => { const full = innerWidth - RAIL - MINMAIN - (rightVisible() ? LAY.right : 0); if (LAY.side < full - 4) { prevSide = LAY.side || 286; LAY.side = full; } else LAY.side = prevSide; applyLayout(); keep("sb-layout", LAY); };
$("#right-max").onclick = () => { const full = innerWidth - RAIL - MINMAIN - LAY.side; if (LAY.right < full - 4) { prevRight = LAY.right || 270; LAY.right = full; } else LAY.right = prevRight; applyLayout(); keep("sb-layout", LAY); };
window.addEventListener("resize", () => { LAY.side = clampW(LAY.side, rightVisible() ? LAY.right : 0); LAY.right = clampW(LAY.right, LAY.side); applyLayout(); });
function setFullscreen(on) {
  document.body.classList.toggle("fs", on);
  if (on && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
const toggleFs = () => setFullscreen(!document.body.classList.contains("fs"));
$("#btn-fs").onclick = toggleFs; $("#fs-exit").onclick = () => setFullscreen(false);
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) document.body.classList.remove("fs"); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("fs")) setFullscreen(false); });

// ---------- agent bridge: lets an AI (via the local API / MCP server) see and drive the app ----------
const AGENT_VIEWS = new Set(["calendar", "today", "find", "ai", "custom", "home", "universe", "notes", "dash", "brain", "chat", "settings", "plugins"]);
sb.on("agent:cmd", async ({ id, type, args }) => {
  let res;
  try { res = await handleAgent(type, args || {}); } catch (e) { res = { error: String(e && e.message ? e.message : e) }; }
  sb.agent.reply(id, res);
});
async function handleAgent(type, a) {
  switch (type) {
    case "state": return { view: S.view, activeNote: core.activePath(), openTabs: S.tabs.map((t) => t.path), vault: S.vault ? S.vault.name : null, notes: S.recs.length, pending: S.chat.filter((m) => m.pending).length };
    case "commands": return commands.all().map((c) => ({ id: c.id, name: c.name, plugin: c.plugin }));
    case "open": if (!a.path) throw new Error("path is required"); await openPath(a.path); return { ok: true, path: a.path };
    case "view": if (!AGENT_VIEWS.has(a.view) && !String(a.view).startsWith("pv:")) throw new Error("view must be one of " + [...AGENT_VIEWS].join(", ")); setView(a.view); return { ok: true };
    case "command": { const c = commands.all().find((x) => x.id === a.id || x.name === a.id); if (!c) throw new Error("no such command: " + a.id); await c.run(); return { ok: true, ran: c.name }; }
    case "say": return agentSay(a.text, a.from, a.replyTo);
    default: throw new Error("unknown command " + type);
  }
}
function agentSay(text, from, replyTo) {
  if (!text.trim()) throw new Error("text is empty");
  const m = { role: "assistant", text, who: from, agent: true, ms: 0, sources: [] };
  let wait = null, home = null;
  for (const s of S.sessions) { const w = s.msgs.find((x) => x.pending && x._id && (replyTo ? x._id === replyTo : true)); if (w) { wait = w; home = s; break; } }
  if (wait) {   // this is the answer to a question typed in the app
    home.msgs[home.msgs.indexOf(wait)] = m; if (home.id !== S.sid) home.unread = true; persistChat();
    if (S.view === "chat") { if (home.id === S.sid) renderChat(); else renderSessionBar(); } else if (SET.toastAgent) toast(from + ": " + text.slice(0, 110), 5200);
    events.emit("agent-say", { from, text }); return { ok: true, answered: replyTo || wait._id };
  }
  S.chat.push(m); persistChat();
  if (S.view === "chat") { if (S.chat.length === 1) $("#chat-log").innerHTML = ""; addMsg(m); $("#chat-log").scrollTop = $("#chat-log").scrollHeight; }
  else { if (SET.toastAgent) toast(from + ": " + text.slice(0, 110), 5200); document.querySelector('.rb[data-v="chat"]').classList.add("badge"); }
  events.emit("agent-say", { from, text });
  return { ok: true };
}
sb.on("note:changed", ({ path }) => {
  const t = S.tabs.find((x) => x.path === path);
  if (t && !t.dirty) sb.read(path).then((txt) => {
    if (txt === t.text) return;                 // our own autosave echoing back
    t.text = txt;
    if (S.tabs[S.active] === t && S.view === "notes") { if (S.mode === "edit" && cm) cm.setText(txt); else showDoc(); }
  }).catch(() => {});
});
document.querySelector('.rb[data-v="chat"]').addEventListener("click", (e) => e.currentTarget.classList.remove("badge"));

// ---------- boot ----------
(async () => {
  S.info = await sb.appInfo(); core.appVersion = S.info.version; drawStatusRight(); sb.stats.get().then(drawStats);
  const v = await sb.vaultGet();
  if (v) { S.vault = v; $("#vname").textContent = v.name; loadDir("", $("#tree")); const d = await sb.indexGet(); if (d) onIndexDone(d); }
  renderWelcome();
  await loadEnabledPlugins();
  setView(SET.startView);
})();

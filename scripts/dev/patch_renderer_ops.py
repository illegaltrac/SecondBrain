import re
base = 'D:/Tools/secondbrain/'

def rd(p):
    return open(base + p, encoding='utf8').read()

def wr(p, s):
    open(base + p, 'w', encoding='utf8').write(s)

# ---------- html ----------
h = rd('src/renderer/index.html')
h = h.replace('<textarea id="editor" spellcheck="false" hidden></textarea>', '<div id="cm" hidden></div>', 1)
h = h.replace('<div id="toasts"></div>', '''<div id="dlg" hidden><div class="box"><h3 id="dlg-title"></h3><input id="dlg-in" spellcheck="false"><small id="dlg-help"></small><div class="dlg-row"><button id="dlg-cancel">Cancel</button><button id="dlg-ok" class="primary">OK</button></div></div></div>
<div id="ctx" hidden></div>
<div id="toasts"></div>''', 1)
wr('src/renderer/index.html', h)

a = rd('src/renderer/app.js')

# ---------- lazy editor ----------
a = a.replace('const lazy = { brain: null, dash: null, graph: null };', 'const lazy = { brain: null, dash: null, graph: null, editor: null };\nconst loadEditor = () => (lazy.editor ||= import("./ui/editor"));', 1)

# ---------- remove the textarea input listener ----------
i0 = a.index('$("#editor").addEventListener("input", () => {')
i1 = a.index('});', i0) + 3
a = a[:i0] + '''// ---- the editor (CodeMirror, loaded on first edit) ----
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
function unmountEditor() { if (cm) { cm.destroy(); cm = null; } const b = $("#cm"); if (b) b.innerHTML = ""; }''' + a[i1:]

# ---------- showDoc edit branch ----------
a = a.replace('''  const ed = $("#editor"), pv = $("#preview");
  if (t.img) { ed.hidden = true; pv.hidden = false;''', '''  const ed = $("#cm"), pv = $("#preview");
  if (t.img) { unmountEditor(); ed.hidden = true; pv.hidden = false;''', 1)
a = a.replace('  if (edit) { ed.value = t.text; ed.focus(); } else await renderPreview(t);', '  if (edit) await mountEditor(t); else { unmountEditor(); await renderPreview(t); }', 1)

# ---------- remove textarea tab handler + spellcheck line ----------
j0 = a.index('// ---- editor niceties ----')
j1 = a.index('const tpl = (name)')
a = a[:j0] + a[j1:]
a = a.replace('  const ed = document.getElementById("editor"); if (ed) ed.spellcheck = !!SET.spellcheck;\n', '', 1)

# ---------- note reload when changed on disk ----------
a = a.replace('''  if (t && !t.dirty) sb.read(path).then((txt) => { t.text = txt; if (S.tabs[S.active] === t && S.view === "notes") showDoc(); }).catch(() => {});''', '''  if (t && !t.dirty) sb.read(path).then((txt) => {
    if (txt === t.text) return;                 // our own autosave echoing back
    t.text = txt;
    if (S.tabs[S.active] === t && S.view === "notes") { if (S.mode === "edit" && cm) cm.setText(txt); else showDoc(); }
  }).catch(() => {});''', 1)

# ---------- cached index status ----------
a = a.replace('  $("#st-left").textContent = `${d.recs.length.toLocaleString()} notes, ${nl.toLocaleString()} links, indexed in ${(d.ms / 1000).toFixed(1)}s`;', '  $("#st-left").textContent = d.cached ? `${d.recs.length.toLocaleString()} notes (from last time, refreshing...)` : `${d.recs.length.toLocaleString()} notes, ${nl.toLocaleString()} links, indexed in ${(d.ms / 1000).toFixed(1)}s`;', 1)

# ---------- tree: remembered expansion + context menus ----------
l0 = a.index('async function loadDir(rel, hostEl) {')
l1 = a.index('// ---------- tabs / documents ----------')
tree = r'''S.expanded = new Set(store("sb-expanded", []));
const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
async function loadDir(rel, hostEl) {
  let r;
  try { r = await sb.list(rel); } catch (e) { hostEl.innerHTML = `<div class="more">${esc(e)}</div>`; return; }
  hostEl.innerHTML = "";
  for (const d of r.dirs) {
    const dpath = (rel ? rel + "/" : "") + d;
    const wrap = document.createElement("div"), n = document.createElement("div");
    n.className = "node dir"; n.innerHTML = `<span class="ic">&#9656;</span><span>${esc(d)}</span>`;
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

'''
a = a[:l0] + tree + a[l1:]

# ---------- createNote: force dir from the menu; real input dialog instead of the unsupported prompt() ----------
a = a.replace('async function createNote(name, dir) {\n  if (SET.newNoteFolder) dir = SET.newNoteFolder;', 'async function createNote(name, dir, force = false) {\n  if (SET.newNoteFolder && !force) dir = SET.newNoteFolder;', 1)
a = re.sub(r'\$\("#btn-new"\)\.onclick = \(\) => \{ const n = prompt\("New note name"\);[^\n]*\n', '$("#btn-new").onclick = async () => { const n = await askText({ title: "New note", placeholder: "Note name", ok: "Create" }); if (n) createNote(n, S.tabs[S.active] ? dirOf(S.tabs[S.active].path) : ""); };\n', a, count=1)
wr('src/renderer/app.js', a)

# ---------- css ----------
c = rd('src/renderer/style.css')
c += '''
/* editor */
#cm{position:absolute;inset:0;overflow:hidden;background:var(--bg)}
#cm .cm-editor{height:100%}
/* dialog + context menu */
#dlg{position:fixed;inset:0;background:rgba(2,3,8,.6);display:flex;justify-content:center;padding-top:18vh;z-index:95;animation:fadein .12s ease-out}
#dlg .box{width:min(440px,90vw);height:fit-content;background:var(--panel);border:1px solid var(--line2);border-radius:14px;padding:18px 18px 14px;box-shadow:0 24px 70px #000}
#dlg h3{margin:0 0 10px;color:#fff;font-size:16px}#dlg input{width:100%;padding:10px 12px;font-size:14px}
#dlg small{display:block;color:var(--faint);margin-top:6px;min-height:1em}.dlg-row{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
#ctx{position:fixed;z-index:96;min-width:190px;background:var(--panel);border:1px solid var(--line2);border-radius:10px;padding:5px;box-shadow:0 14px 44px rgba(0,0,0,.65)}
.ctx-i{display:block;width:100%;text-align:left;background:none;border:0;border-radius:7px;padding:6px 11px;color:var(--text);font-size:13px}
.ctx-i:hover{background:rgba(var(--acc-rgb),.18)}.ctx-i.danger{color:#ff9aa5}.ctx-sep{height:1px;background:var(--line);margin:4px 2px}
'''
wr('src/renderer/style.css', c)
print('renderer ops patched')

base = 'D:/Tools/secondbrain/'

def rd(p):
    return open(base + p, encoding='utf8').read()

def wr(p, s):
    open(base + p, 'w', encoding='utf8').write(s)

m = rd('src/main/main.js')

m = m.replace('const community = require("./community");', 'const community = require("./community");\nconst ops = require("./vault-ops");', 1)

# readiness promise + cache helpers
m = m.replace('let LAST = null; // last index payload, re-sent to a reloaded window', r'''let LAST = null; // last index payload, re-sent to a reloaded window
let readyResolve = () => {};
state.whenReady = () => new Promise((r) => { if (state.notes.length) r(); else readyResolve = r; });
const INDEX_CACHE = path.join(app.getPath("userData"), "index-cache.json");
let cacheTimer = 0;
function saveIndexCache() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => { try { if (LAST && state.vault) fs.writeFileSync(INDEX_CACHE, JSON.stringify({ vault: state.vault, at: Date.now(), recs: LAST.recs, links: LAST.links })); } catch { /* ignore */ } }, 5000);
}
function loadIndexCache(dir) {
  try { const c = JSON.parse(fs.readFileSync(INDEX_CACHE, "utf8")); return c.vault === dir ? c : null; } catch { return null; }
}''', 1)
m = m.replace('    LAST = { recs, links: r.links, ms: state.lastIndexMs };\n    send("index:done", LAST);', '    LAST = { recs, links: r.links, ms: state.lastIndexMs };\n    send("index:done", LAST);\n    readyResolve(); saveIndexCache();', 1)

# open vault: show the cached index instantly, then refresh; start the watcher
m = m.replace('  if (win) { win.setTitle("SecondBrain - " + path.basename(dir)); send("vault:opened", { dir, name: path.basename(dir) }); }\n  buildIndex();\n}', r'''  if (win) { win.setTitle("SecondBrain - " + path.basename(dir)); send("vault:opened", { dir, name: path.basename(dir) }); }
  const cached = loadIndexCache(dir);
  if (cached) { LAST = { recs: cached.recs, links: cached.links, ms: 0, cached: true }; send("index:done", LAST); }
  buildIndex();
  startWatch();
}

// ---- live file watching: notes changed by other tools or AI agents show up immediately ----
let watcher = null, watchTimer = 0, reindexSoon = 0;
const watchPending = new Set();
function scheduleReindex(ms = 6000) { clearTimeout(reindexSoon); reindexSoon = setTimeout(() => { if (!state.indexing) buildIndex(false, true); else scheduleReindex(4000); }, ms); }
function stopWatch() { if (watcher) { try { watcher.close(); } catch { /* ignore */ } watcher = null; } }
function startWatch() {
  stopWatch();
  try {
    watcher = fs.watch(state.vault, { recursive: true }, (_ev, name) => {
      if (!name) return;
      const rel = norm(name);
      if (rel.split("/").some((s) => s.startsWith(".")) || !NOTE_RE.test(rel)) return;   // cheap filter first: ignore hidden folders and non-notes
      watchPending.add(rel); clearTimeout(watchTimer); watchTimer = setTimeout(flushWatch, 700);
    });
    watcher.on("error", () => stopWatch());
  } catch { /* recursive watching unsupported here: manual re-scan still works */ }
}
async function flushWatch() {
  const files = [...watchPending]; watchPending.clear();
  if (files.length > 150) { scheduleReindex(1500); return; }
  let structural = false;
  for (const rel of files) {
    let text = null;
    try { text = await fsp.readFile(abs(rel), "utf8"); } catch { /* gone */ }
    const n = state.notes.find((x) => x.path === rel);
    if (text === null || !n) { structural = true; continue; }
    n.lc = Buffer.from(text.slice(0, LC_MAX).toLowerCase(), "utf8"); n.mtime = Date.now(); n.words = (text.match(/\S+/g) || []).length;
    send("note:changed", { path: rel });
  }
  if (structural) send("files:changed", {});
  scheduleReindex(structural ? 1500 : 6000);   // links, backlinks and the graph catch up shortly
}''', 1)

# vault change: reset readiness
m = m.replace('  vault = dir; notes = []', '  vault = dir; notes = []') if False else m
m = m.replace('  state.vault = dir; state.notes = []; state.links = {}; state.inbound = new Map(); LAST = null;', '  state.vault = dir; state.notes = []; state.links = {}; state.inbound = new Map(); LAST = null; readyResolve = () => {};', 1)

# silent flag for the writes-triggered reindex stays; IPC for file operations
ipc = r'''
// ---- file operations (rename/move rewrites links, delete goes to .trash) ----
const fileOp = (fn) => async (_e, ...args) => { try { const r = await fn(...args); scheduleReindex(800); send("files:changed", {}); return { ok: true, ...r }; } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; } };
ipcMain.handle("fs:rename", fileOp(async (from, to) => ops.rename(state.vault, state.notes, state.inbound, from, to)));
ipcMain.handle("fs:trash", fileOp(async (rel) => ({ trashed: await ops.trash(state.vault, rel) })));
ipcMain.handle("fs:mkdir", fileOp(async (rel) => ({ dir: await ops.mkdir(state.vault, rel) })));
'''
m = m.replace('// ---- IPC ----', ipc + '\n// ---- IPC ----', 1)
wr('src/main/main.js', m)

pl = rd('src/main/preload.js')
pl = pl.replace('  cfg: {', '  fsops: { rename: inv("fs:rename"), trash: inv("fs:trash"), mkdir: inv("fs:mkdir") },\n  cfg: {', 1)
wr('src/main/preload.js', pl)

# api: wait for the first index instead of answering empty
a = rd('src/main/api.js')
a = a.replace('      if (!st.vault) return json({ error: "no vault open" }, 503);', '      if (!st.vault) return json({ error: "no vault open" }, 503);\n      if (!st.notes.length && st.indexing && st.whenReady && u.pathname !== "/status") await Promise.race([st.whenReady(), new Promise((r) => setTimeout(r, 20000))]);', 1)
wr('src/main/api.js', a)
print('ops wired')

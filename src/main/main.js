"use strict";
// SecondBrain main process: window, vault index, local API, chat, plugin discovery.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require("electron");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const crypto = require("crypto");
const { scanVault, NOTE_RE, LC_MAX } = require("./indexer");
const S = require("./search");
const { startApi, DEFAULT_PORT } = require("./api");
const { chat, runCli } = require("./chat");
const { discover } = require("./plugins");
const builder = require("./plugin-builder");
const { Stats } = require("./tokens");
const community = require("./community");
const ops = require("./vault-ops");
const updater = require("./updater");

app.setAppUserModelId("SecondBrain");
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=512");
// Measured on a 5,600-note vault: these let the GPU process give memory back after the 3D view closes (about 120 MB).
app.commandLine.appendSwitch("disable-accelerated-2d-canvas");
app.commandLine.appendSwitch("disable-gpu-rasterization");

const ROOT = path.join(__dirname, "..", "..");
const CFG = path.join(app.getPath("userData"), "config.json");
const EMPTY_CACHE = path.join(app.getPath("userData"), "empty-dirs.json");
const USER_PLUGINS = path.join(app.getPath("userData"), "plugins");
const PLUGIN_DATA = path.join(app.getPath("userData"), "plugin-data");

const TOKEN_FILE = path.join(app.getPath("userData"), "agent-token");
function agentToken() {
  try { const t = fs.readFileSync(TOKEN_FILE, "utf8").trim(); if (t) return t; } catch { /* create below */ }
  const t = crypto.randomBytes(24).toString("hex");
  try { fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true }); fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); } catch { /* ignore */ }
  return t;
}
const state = { vault: null, notes: [], links: {}, inbound: new Map(), indexing: false, lastIndexMs: 0, reindex: (full) => buildIndex(full), control: { enabled: true, token: "" }, ops: {}, settings: {} };
let win = null;
let LAST = null; // last index payload, re-sent to a reloaded window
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
}

const loadCfg = () => { try { return JSON.parse(fs.readFileSync(CFG, "utf8")); } catch { return {}; } };
const saveCfg = (c) => { try { fs.mkdirSync(path.dirname(CFG), { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(c, null, 1)); } catch { /* ignore */ } };
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };
const norm = (p) => p.split("\\").join("/");
function abs(rel) {
  const full = path.resolve(state.vault, rel);
  if (full !== path.resolve(state.vault) && !full.startsWith(path.resolve(state.vault) + path.sep)) throw new Error("path outside the vault");
  return full;
}

async function buildIndex(full, silent) {
  if (state.indexing || !state.vault) return;
  state.indexing = true;
  const t0 = Date.now();
  try {
    const r = await scanVault(state.vault, { onProgress: silent ? undefined : (m) => send("index:progress", m), full: !!full || state.settings.skipEmpty === false, cacheFile: EMPTY_CACHE, exclude: state.settings.excludeDirs || [] });
    state.notes = r.notes; state.links = r.links; state.inbound = r.inbound;
    state.lastIndexMs = Date.now() - t0;
    const recs = r.notes.map((n) => ({ path: n.path, title: n.title, mtime: n.mtime, size: n.size, words: n.words, tags: n.tags, links: r.links[n.path] ? Object.keys(r.links[n.path]).length : 0 }));
    writeAgentIndex(recs);
    LAST = { recs, links: r.links, ms: state.lastIndexMs };
    send("index:done", LAST);
    readyResolve(); saveIndexCache();
  } catch (e) { send("index:progress", { phase: "error", error: String(e) }); }
  finally { state.indexing = false; }
}

// A compact on-disk map any tool can read without the app: <vault>/.secondbrain/index.json
function writeAgentIndex(recs) {
  try {
    const dir = path.join(state.vault, ".secondbrain");
    fs.mkdirSync(dir, { recursive: true });
    const idx = new Map(recs.map((r, i) => [r.path, i]));
    const edges = [];
    for (const [a, o] of Object.entries(state.links)) for (const b of Object.keys(o)) edges.push([idx.get(a), idx.get(b)]);
    fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ app: "SecondBrain", vault: state.vault, builtAt: Date.now(), notes: recs.map((r) => [r.path, r.title, Math.round(r.mtime), r.words, r.tags.join(",")]), edges }));
    fs.writeFileSync(path.join(dir, "README.md"), `# SecondBrain index\n\nRead this vault from scripts or AI agents: \`node <SecondBrain>/cli/sb.mjs search "words"\` (see docs/AGENT-API.md in the app folder).\nLive API while the app is open: http://127.0.0.1:${process.env.SB_PORT || DEFAULT_PORT}/status\nIndex rebuilt: ${new Date().toISOString()}\n`);
  } catch { /* read-only vault */ }
}

function openVault(dir) {
  state.vault = dir; state.notes = []; state.links = {}; state.inbound = new Map(); LAST = null; readyResolve = () => {};
  const c = loadCfg(); c.vault = dir; c.recent = [dir, ...(c.recent || []).filter((x) => x !== dir)].slice(0, 8); saveCfg(c);
  if (win) { win.setTitle("SecondBrain - " + path.basename(dir)); send("vault:opened", { dir, name: path.basename(dir) }); }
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
}


// ---- agent control: writes go through here, UI commands go through the renderer bridge ----
const pending = new Map();
let bridgeSeq = 0;
function bridge(type, args) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error("no window"));
    const id = ++bridgeSeq;
    const t = setTimeout(() => { pending.delete(id); reject(new Error("the app did not answer in time")); }, 8000);
    pending.set(id, (res) => { clearTimeout(t); resolve(res); });
    send("agent:cmd", { id, type, args });
  });
}
ipcMain.on("agent:reply", (_e, id, res) => { const f = pending.get(id); if (f) { pending.delete(id); f(res); } });
const WRITABLE = /\.(md|markdown|txt|canvas)$/i;
function notePath(rel) {
  rel = String(rel || "").split("\\").join("/").replace(/^\/+/, "");
  if (!rel || !WRITABLE.test(rel)) throw new Error("path must be a note file (.md, .markdown, .txt or .canvas)");
  if (rel.split("/").some((seg) => seg.startsWith(".")) ) throw new Error("hidden folders are not writable");
  abs(rel); return rel;
}
let reindexTimer = 0;
function touched(rel, text) {
  const lc = Buffer.from(text.slice(0, LC_MAX).toLowerCase(), "utf8");
  const n = state.notes.find((x) => x.path === rel);
  if (n) { n.lc = lc; n.mtime = Date.now(); n.words = (text.match(/\S+/g) || []).length; }
  else if (NOTE_RE.test(rel)) state.notes.push({ path: rel, title: path.basename(rel).replace(NOTE_RE, ""), mtime: Date.now(), size: text.length, words: 0, tags: [], lc });
  send("note:changed", { path: rel });
  clearTimeout(reindexTimer); reindexTimer = setTimeout(() => buildIndex(false, true), 2500);
}
state.stats = new Stats(path.join(app.getPath("userData"), "token-stats.json"));
{
  const rec0 = state.stats.record.bind(state.stats); let t = 0;
  state.stats.record = (x) => { const r = rec0(x); clearTimeout(t); t = setTimeout(() => send("agent:stats", state.stats.snapshot()), 300); return r; };
}
ipcMain.handle("stats:get", () => state.stats.snapshot());
ipcMain.handle("stats:reset", () => { state.stats.reset(); send("agent:stats", state.stats.snapshot()); return true; });
state.activity = (ev) => send("agent:activity", { ...ev, t: Date.now() });
// AIs connected through MCP: who has said hello, and the questions typed in the app waiting for an AI to pick up
state.agents = new Map();
state.inbox = [];
state.seenAgent = (who) => { const isNew = !state.agents.has(who); state.agents.set(who, Date.now()); if (isNew) send("mcp:agents", [...state.agents.keys()]); };
ipcMain.handle("mcp:status", () => ({ agents: [...state.agents.entries()].map(([who, last]) => ({ who, last })), waiting: state.inbox.length }));
state.lastPoll = 0; state.askPending = new Set();
state.askDone = (id) => { if (id) state.askPending.delete(String(id)); else state.askPending.clear(); };
// A question typed in the app: if an AI is already listening (long-polling), it gets it at once. If not, start Claude
// in the background with the SecondBrain MCP so the reply still comes without anyone pasting anything.
async function autoAnswer(q) {
  const say = (text) => state.ops.bridge("say", { text, from: "SecondBrain", replyTo: q.id }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  if (!state.askPending.has(q.id)) return;                       // already picked up
  if (Date.now() - state.lastPoll < 32000) return;               // a connected AI is listening and will take it
  if (q.to && !/claude/i.test(q.to)) return;                      // addressed to another AI: only that AI answers
  if ((state.settings || {}).autoReply === false) return;
  const det = await detectCli("claude").catch(() => ({ installed: false }));
  if (!det.installed) return say("Nobody is listening yet. Tell your connected Claude: call wait_for_user_message in a loop. (Claude Code is not installed here, so SecondBrain cannot start it for you.)");
  if (det.loggedIn === false) return say("Nobody is listening, and Claude Code on this PC is not signed in, so I cannot start it for you. Run `claude auth login` in a terminal once, or tell your connected Claude: call wait_for_user_message in a loop.");
  const cfgFile = path.join(app.getPath("userData"), "auto-mcp.json");
  fs.writeFileSync(cfgFile, JSON.stringify({ mcpServers: { secondbrain: { command: "node", args: [path.join(ROOT, "mcp", "server.mjs")], env: { SB_FROM: "Claude", SB_PORT: String(Number(process.env.SB_PORT) || DEFAULT_PORT), SB_USERDATA: app.getPath("userData") } } } }));
  const tools = ["get_context", "vault_map", "search_notes", "outline", "read_note", "backlinks", "recent_notes", "say_in_app"].map((t) => "mcp__secondbrain__" + t).join(",");
  const prompt = `A user typed this question in SecondBrain's chat. Answer it from their notes: call get_context (and read_note with a section if you need more), then reply by calling say_in_app with reply_to="${q.id}". Keep the reply short and cite note titles.\n\nQUESTION: ${q.text}\n${q.note ? "They have this note open: " + q.note + "\n" : ""}`;
  const r = await require("./chat").runCli("claude", ["-p", "--mcp-config", cfgFile, "--strict-mcp-config", "--allowedTools", tools, "--model", "sonnet"], prompt, state.vault, 240000);
  if (state.askPending.has(q.id)) say("Claude started but did not reply. " + String(r.err || r.out || "").trim().slice(-300));
}
ipcMain.handle("mcp:ask", (_e, q) => { const item = { id: String(q.id), text: String(q.text || ""), note: q.note || null, to: q.to ? String(q.to) : null, t: Date.now() }; state.inbox.push(item); state.askPending.add(item.id); autoAnswer(item).catch(() => {}); return true; });
ipcMain.handle("mcp:cancel", (_e, id) => { state.inbox = state.inbox.filter((x) => x.id !== String(id)); return true; });
state.ops = {
  bridge,
  async write(rel, text, overwrite) { rel = notePath(rel); if (!overwrite && fs.existsSync(abs(rel))) throw new Error("note exists (pass overwrite:true)"); await fsp.mkdir(path.dirname(abs(rel)), { recursive: true }); await fsp.writeFile(abs(rel), text, "utf8"); touched(rel, text); return { ok: true, path: rel, bytes: Buffer.byteLength(text) }; },
  async append(rel, text) { rel = notePath(rel); let cur = ""; try { cur = await fsp.readFile(abs(rel), "utf8"); } catch { /* new note */ } const out = cur + (cur && !cur.endsWith("\n") ? "\n" : "") + text + (text.endsWith("\n") ? "" : "\n"); await fsp.mkdir(path.dirname(abs(rel)), { recursive: true }); await fsp.writeFile(abs(rel), out, "utf8"); touched(rel, out); return { ok: true, path: rel, bytes: Buffer.byteLength(out) }; },
  async replace(rel, find, replacement) { rel = notePath(rel); if (!find) throw new Error("find must not be empty"); const cur = await fsp.readFile(abs(rel), "utf8"); const i = cur.indexOf(find); if (i < 0) throw new Error("text to replace was not found"); const out = cur.slice(0, i) + replacement + cur.slice(i + find.length); await fsp.writeFile(abs(rel), out, "utf8"); touched(rel, out); return { ok: true, path: rel }; },
};
ipcMain.handle("agent:info", () => ({ enabled: state.control.enabled, tokenFile: TOKEN_FILE, port: Number(process.env.SB_PORT) || DEFAULT_PORT, mcp: path.join(ROOT, "mcp", "server.mjs"), cli: path.join(ROOT, "cli", "sb.mjs"), skill: path.join(ROOT, "skills", "secondbrain", "SKILL.md") }));
ipcMain.handle("cfg:get", () => ({ ...state.settings, _vault: state.vault }));
ipcMain.handle("cfg:set", (_e, patch) => { state.settings = { ...state.settings, ...patch }; const c = loadCfg(); c.settings = state.settings; saveCfg(c); return true; });
ipcMain.handle("agent:regen", () => { const t = crypto.randomBytes(24).toString("hex"); try { fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); } catch { /* ignore */ } state.control.token = t; return true; });
ipcMain.handle("app:paths", () => ({ data: app.getPath("userData"), vault: state.vault, plugins: USER_PLUGINS, diag: { version: app.getVersion(), electron: process.versions.electron, node: process.versions.node, platform: process.platform + " " + process.arch, notes: state.notes.length, indexMs: state.lastIndexMs } }));
ipcMain.handle("app:openPath", (_e, which) => { const p = which === "vault" ? state.vault : app.getPath("userData"); if (p) shell.openPath(p); });
ipcMain.handle("agent:enable", (_e, on) => { state.control.enabled = !!on; const c = loadCfg(); c.agentControl = !!on; saveCfg(c); return true; });


// ---- AI connections: is the CLI installed, and is it signed in? ----
async function detectCli(id) {
  const tmp = require("os").tmpdir();
  const v = await runCli(id, ["--version"], "", tmp, 9000);
  const out = ((v.out || "") + (v.err || "")).trim();
  if (v.code !== 0 || !out || /not recognized|not found|ENOENT/i.test(out)) return { id, installed: false, detail: "Not found on this computer." };
  const version = out.split(/\r?\n/)[0].slice(0, 60);
  let loggedIn = null, detail = version;
  if (id === "claude") {
    const s = await runCli("claude", ["auth", "status"], "", tmp, 9000);
    const t = ((s.out || "") + (s.err || "")).trim();
    try { const j = JSON.parse(t); loggedIn = !!j.loggedIn; detail = loggedIn ? "Signed in. " + version : "Not signed in."; } catch { loggedIn = /logged in|signed in/i.test(t) && !/not logged|not signed/i.test(t) ? true : /not logged|not signed|please run|login/i.test(t) ? false : null; }
  } else {
    const s = await runCli("codex", ["login", "status"], "", tmp, 9000);
    const t = ((s.out || "") + (s.err || "")).trim();
    loggedIn = /logged in|signed in|chatgpt|api key/i.test(t) && !/not logged|not signed/i.test(t) ? true : /not logged|not signed/i.test(t) ? false : null;
    detail = loggedIn ? "Signed in. " + version : loggedIn === false ? "Not signed in." : version;
  }
  return { id, installed: true, loggedIn, detail };
}
ipcMain.handle("chat:detect", async (_e, id) => { try { return await detectCli(id); } catch (e) { return { id, installed: false, detail: String(e) }; } });


// ---- file operations (rename/move rewrites links, delete goes to .trash) ----
const fileOp = (fn) => async (_e, ...args) => { try { const r = await fn(...args); scheduleReindex(800); send("files:changed", {}); return { ok: true, ...r }; } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; } };
ipcMain.handle("fs:rename", fileOp(async (from, to) => ops.rename(state.vault, state.notes, state.inbound, from, to)));
ipcMain.handle("fs:trash", fileOp(async (rel) => ({ trashed: await ops.trash(state.vault, rel) })));
ipcMain.handle("fs:mkdir", fileOp(async (rel) => ({ dir: await ops.mkdir(state.vault, rel) })));

// ---- IPC ----
ipcMain.handle("app:info", () => ({ version: app.getVersion(), apiPort: Number(process.env.SB_PORT) || Number(state.settings.apiPort) || DEFAULT_PORT, userPlugins: USER_PLUGINS, recent: loadCfg().recent || [] }));
ipcMain.handle("vault:get", () => (state.vault ? { dir: state.vault, name: path.basename(state.vault) } : null));
ipcMain.handle("vault:pick", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"], title: "Open a vault folder" });
  if (!r.canceled && r.filePaths[0]) openVault(r.filePaths[0]);
});
ipcMain.handle("vault:open", (_e, dir) => { if (dir && fs.existsSync(dir)) openVault(dir); });
ipcMain.handle("index:get", () => LAST);
ipcMain.handle("index:start", (_e, full) => buildIndex(full));
ipcMain.handle("fs:list", async (_e, rel) => {
  const ents = await fsp.readdir(abs(rel || ""), { withFileTypes: true });
  const dirs = [], files = [];
  for (const e of ents) { if (e.name.startsWith(".")) continue; (e.isDirectory() ? dirs : files).push(e.name); }
  const by = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  dirs.sort(by); files.sort(by);
  return { dirs, files: files.slice(0, 1500), hidden: Math.max(0, files.length - 1500) };
});
ipcMain.handle("fs:read", (_e, rel) => fsp.readFile(abs(rel), "utf8"));
ipcMain.handle("fs:write", async (_e, rel, text) => {
  await fsp.mkdir(path.dirname(abs(rel)), { recursive: true });
  await fsp.writeFile(abs(rel), text, "utf8");
  const lc = Buffer.from(text.slice(0, LC_MAX).toLowerCase(), "utf8");
  const n = state.notes.find((x) => x.path === rel);
  if (n) { n.lc = lc; n.mtime = Date.now(); n.words = (text.match(/\S+/g) || []).length; }
  else if (NOTE_RE.test(rel)) state.notes.push({ path: rel, title: path.basename(rel).replace(NOTE_RE, ""), mtime: Date.now(), size: text.length, words: 0, tags: [], lc });
  return true;
});
ipcMain.handle("fs:exists", (_e, rel) => fs.existsSync(abs(rel)));
ipcMain.handle("fs:url", (_e, rel) => "file:///" + norm(abs(rel)).replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/").replace("%3A", ":"));
ipcMain.handle("search", (_e, q) => S.search(state.notes, state.vault, q));
ipcMain.handle("backlinks", (_e, rel) => S.backlinks(state.inbound, state.vault, rel));
ipcMain.handle("note:resolve", (_e, name) => { const n = S.resolveNote(state.notes, name); return n ? n.path : null; });
ipcMain.handle("context", (_e, q, notePath) => S.contextBlock(state.notes, state.vault, q, 6, notePath));
ipcMain.handle("reveal", (_e, rel) => shell.showItemInFolder(abs(rel)));
ipcMain.handle("chat", (_e, req) => chat(state, req));
ipcMain.handle("mem", () => app.getAppMetrics().reduce((a, m) => a + (m.memory.privateBytes || m.memory.workingSetSize || 0), 0) / 1024);
ipcMain.handle("mem:detail", () => {
  const u = process.memoryUsage();
  return { procs: app.getAppMetrics().map((m) => ({ type: m.type, mb: Math.round((m.memory.privateBytes || m.memory.workingSetSize || 0) / 1024) })), main: { heap: Math.round(u.heapUsed / 1048576), external: Math.round(u.external / 1048576), buffers: Math.round(u.arrayBuffers / 1048576), rss: Math.round(u.rss / 1048576) }, notes: state.notes.length, lcMB: Math.round(state.notes.reduce((a, n) => a + (n.lc ? n.lc.length : 0), 0) / 1048576) };
});

// plugins
ipcMain.handle("plugins:list", () => discover(path.join(ROOT, "plugins"), USER_PLUGINS, loadCfg().plugins || {}));
ipcMain.handle("plugins:enable", (_e, id, on) => { const c = loadCfg(); c.plugins = { ...(c.plugins || {}), [id]: !!on }; saveCfg(c); return true; });
ipcMain.handle("plugins:prompt", (_e, description) => builder.promptFor(ROOT, description || "(describe your plugin here)"));
ipcMain.handle("plugins:build", async (_e, req) => { try { return { ok: true, ...(await builder.build({ rootDir: ROOT, userDir: USER_PLUGINS, description: req.description, provider: req.provider })) }; } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; } });

// ---- community plugins ----
const COMMUNITY_DIR = path.join(ROOT, "community");
const SEED_REGISTRY = path.join(COMMUNITY_DIR, "registry.json");
const userPluginIds = () => { try { return fs.readdirSync(USER_PLUGINS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
ipcMain.handle("community:registry", async () => {
  const url = loadCfg().registryUrl || "";
  try {
    const reg = await community.loadRegistry(url || SEED_REGISTRY);
    return { ok: true, source: url ? "url" : "seed", url, installed: userPluginIds(), ...reg };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e), url, source: url ? "url" : "seed" }; }
});
ipcMain.handle("community:setRegistry", (_e, url) => { const c = loadCfg(); c.registryUrl = String(url || "").trim(); saveCfg(c); return true; });
ipcMain.handle("community:install", async (_e, entry, source) => {
  try {
    if (source !== "seed" && !/^https:\/\//i.test(entry.bundle)) throw new Error("Registry plugins must be hosted at an https:// address.");
    if (source === "seed" && !/^https:\/\//i.test(entry.bundle) && path.resolve(COMMUNITY_DIR, entry.bundle).indexOf(COMMUNITY_DIR) !== 0) throw new Error("bad bundle path");
    return { ok: true, ...(await community.installEntry(USER_PLUGINS, entry, COMMUNITY_DIR, !!entry.replace)) };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
});
ipcMain.handle("community:installFile", async () => {
  try {
    const r = await dialog.showOpenDialog(win, { title: "Install a plugin file", properties: ["openFile"], filters: [{ name: "SecondBrain plugin", extensions: ["sbplugin", "json"] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
    return { ok: true, ...community.installBundle(USER_PLUGINS, fs.readFileSync(r.filePaths[0], "utf8")) };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
});
ipcMain.handle("community:installUrl", async (_e, url) => {
  try { return { ok: true, ...community.installBundle(USER_PLUGINS, await community.fetchText(String(url).trim())) }; }
  catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
});
ipcMain.handle("community:mine", () => userPluginIds());
ipcMain.handle("community:export", async (_e, id) => {
  try {
    if (!userPluginIds().includes(id)) throw new Error("Only plugins in your plugins folder can be exported.");
    const bundle = community.packDir(path.join(USER_PLUGINS, id));
    const r = await dialog.showSaveDialog(win, { title: "Save plugin file", defaultPath: id + ".sbplugin", filters: [{ name: "SecondBrain plugin", extensions: ["sbplugin"] }] });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    fs.writeFileSync(r.filePath, community.serialize(bundle));
    return { ok: true, file: r.filePath, entry: community.entryFor(bundle), submitUrl: loadCfg().submitUrl || "" };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
});
ipcMain.handle("plugins:remove", (_e, id) => {
  if (!userPluginIds().includes(id)) return false;
  fs.rmSync(path.join(USER_PLUGINS, id), { recursive: true, force: true });
  const c = loadCfg(); if (c.plugins) { delete c.plugins[id]; saveCfg(c); }
  return true;
});

ipcMain.handle("plugins:folder", () => { fs.mkdirSync(USER_PLUGINS, { recursive: true }); shell.openPath(USER_PLUGINS); });
ipcMain.handle("plugins:data:get", (_e, id) => { try { return JSON.parse(fs.readFileSync(path.join(PLUGIN_DATA, id.replace(/[^a-z0-9-]/g, "") + ".json"), "utf8")); } catch { return null; } });
ipcMain.handle("plugins:data:set", (_e, id, data) => { fs.mkdirSync(PLUGIN_DATA, { recursive: true }); fs.writeFileSync(path.join(PLUGIN_DATA, id.replace(/[^a-z0-9-]/g, "") + ".json"), JSON.stringify(data)); return true; });
ipcMain.handle("open:external", (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });

function createWindow() {
  win = new BrowserWindow({
    width: 1560, height: 960, minWidth: 980, minHeight: 620, backgroundColor: "#08090b",
    title: "SecondBrain", show: process.env.SB_TEST !== "1", skipTaskbar: process.env.SB_TEST === "1", icon: path.join(ROOT, "build", "icon.ico"), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(ROOT, "src", "renderer", "index.html"));
  win.webContents.on("did-finish-load", () => {
    if (state.vault) { send("vault:opened", { dir: state.vault, name: path.basename(state.vault) }); if (LAST) send("index:done", LAST); else if (!state.indexing) buildIndex(); return; }
    const c = loadCfg();
    const start = process.argv.find((a, i) => i > 0 && !a.startsWith("-") && fs.existsSync(a) && fs.statSync(a).isDirectory() && path.resolve(a) !== ROOT) || (c.vault && fs.existsSync(c.vault) && state.settings.autoOpen !== false ? c.vault : null);
    if (start) openVault(start);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
}

app.whenReady().then(() => { state.control.token = agentToken(); state.settings = loadCfg().settings || {}; state.control.enabled = loadCfg().agentControl !== false; startApi(() => state, Number(process.env.SB_PORT) || Number(state.settings.apiPort) || undefined); createWindow(); updater.init({ app, ipcMain, send, root: ROOT, getSettings: () => state.settings }); });
app.on("window-all-closed", () => app.quit());

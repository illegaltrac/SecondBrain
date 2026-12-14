"use strict";
// Update checking and auto-update.
//  - Installed (packaged) builds: electron-updater downloads the new version from the GitHub release in the background and
//    offers "Restart to update".
//  - Every build (also when run from source): the latest GitHub release is fetched so the app can show what is new.
// The repository comes from package.json ("repository" or build.publish).
const fs = require("fs");
const path = require("path");

function repoOf(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const pub = pkg.build && pkg.build.publish && pkg.build.publish[0];
    if (pub && pub.owner && pub.repo) return { owner: pub.owner, repo: pub.repo };
  } catch { /* fall through */ }
  return null;
}

const num = (v) => String(v).replace(/^v/i, "").split("-")[0].split(".").map((x) => parseInt(x, 10) || 0);
function newer(a, b) { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }

function init({ app, ipcMain, send, root, getSettings }) {
  const repo = repoOf(root);
  const state = { current: app.getVersion(), latest: null, available: false, notes: "", url: "", status: "idle", progress: 0, error: "", packaged: app.isPackaged };
  const push = () => send("update:state", state);
  let auto = null;

  if (app.isPackaged) {
    try {
      auto = require("electron-updater").autoUpdater;
      auto.autoDownload = true; auto.autoInstallOnAppQuit = true;
      auto.on("download-progress", (p) => { state.status = "downloading"; state.progress = Math.round(p.percent || 0); push(); });
      auto.on("update-downloaded", () => { state.status = "ready"; state.progress = 100; push(); });
      auto.on("error", (e) => { state.status = "idle"; state.error = String(e && e.message ? e.message : e).slice(0, 200); push(); });
    } catch { auto = null; }
  }

  async function check(manual) {
    if (!repo) { state.error = "no repository configured"; return state; }
    state.status = state.status === "ready" || state.status === "downloading" ? state.status : "checking"; push();
    try {
      const r = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`, { headers: { accept: "application/vnd.github+json", "user-agent": "SecondBrain" }, signal: AbortSignal.timeout(12000) });
      if (r.status === 404) { state.latest = state.current; state.available = false; state.error = ""; }
      else if (!r.ok) throw new Error("GitHub answered " + r.status);
      else {
        const j = await r.json();
        state.latest = String(j.tag_name || "").replace(/^v/i, "");
        state.notes = String(j.body || "").slice(0, 20000); state.url = j.html_url || "";
        state.available = !!state.latest && newer(state.latest, state.current);
        state.error = "";
        if (state.available && auto && state.status !== "downloading" && state.status !== "ready") { try { await auto.checkForUpdates(); } catch { /* reported through the error event */ } }
      }
    } catch (e) { state.error = manual ? String(e && e.message ? e.message : e) : ""; }
    if (state.status === "checking") state.status = "idle";
    push(); return state;
  }

  ipcMain.handle("update:check", () => check(true));
  ipcMain.handle("update:state", () => state);
  ipcMain.handle("update:install", () => { if (auto && state.status === "ready") { auto.quitAndInstall(); return true; } return false; });
  ipcMain.handle("update:changelog", () => { try { return fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"); } catch { return ""; } });

  const enabled = () => (getSettings() || {}).autoUpdate !== false;
  setTimeout(() => { if (enabled()) check(false); }, 6000);
  setInterval(() => { if (enabled()) check(false); }, 6 * 3600 * 1000).unref();
  return { check, state };
}

module.exports = { init, newer };

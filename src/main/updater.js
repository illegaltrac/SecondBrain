"use strict";
// Update checking and auto-update.
//  - Installed (packaged) builds: electron-updater downloads the new version from the GitHub release in the background and
//    offers "Restart to update".
//  - Every build (also when run from source): the latest GitHub release is fetched so the app can show what is new.
// The repository comes from package.json ("repository" or build.publish).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");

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
  const state = { current: app.getVersion(), latest: null, available: false, notes: "", url: "", status: "idle", progress: 0, error: "", packaged: app.isPackaged, asset: "" };
  const push = () => send("update:state", state);
  let auto = null;

  if (app.isPackaged) {
    try {
      auto = require("electron-updater").autoUpdater;
      auto.autoDownload = true; auto.autoInstallOnAppQuit = true;
      auto.on("download-progress", (p) => { state.status = "downloading"; state.progress = Math.round(p.percent || 0); push(); });
      auto.on("update-downloaded", () => { state.status = "ready"; state.progress = 100; push(); if (state.installWhenReady) setTimeout(() => auto.quitAndInstall(), 600); });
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
        const a = (j.assets || []).find((x) => x.name === "secondbrain-app.zip"); state.asset = a ? a.browser_download_url : "";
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
  // Copies run from source (no installer) update from a prebuilt bundle attached to the release: download, unpack,
  // let a tiny helper copy the files over after this app has quit, then start the app again.
  async function applyBundle() {
    if (process.env.SB_UPDATE_ASSET) state.asset = process.env.SB_UPDATE_ASSET;   // test hook
    if (!state.asset) { state.error = "this release has no app bundle yet, try again in a few minutes"; push(); return false; }
    const work = path.join(app.getPath("userData"), "update"); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    const zip = path.join(work, "app.zip"), stage = path.join(work, "stage");
    try {
      state.status = "downloading"; state.progress = 0; state.error = ""; push();
      const r = await fetch(state.asset, { headers: { "user-agent": "SecondBrain" } });
      if (!r.ok || !r.body) throw new Error("download failed (" + r.status + ")");
      const total = Number(r.headers.get("content-length")) || 0; let got = 0, last = 0;
      const out = fs.createWriteStream(zip);
      for await (const chunk of r.body) { out.write(chunk); got += chunk.length; if (total && Date.now() - last > 250) { last = Date.now(); state.progress = Math.round((got / total) * 100); push(); } }
      await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
      fs.mkdirSync(stage, { recursive: true });
      await new Promise((res, rej) => {
        const cb = (e) => (e ? rej(e) : res());
        if (process.platform === "win32") execFile("powershell", ["-NoProfile", "-Command", `Expand-Archive -Force -LiteralPath '${zip}' -DestinationPath '${stage}'`], { windowsHide: true }, cb);
        else execFile("unzip", ["-o", zip, "-d", stage], cb);
      });
      if (!fs.existsSync(path.join(stage, "package.json"))) throw new Error("the update bundle looks wrong");
      const helper = path.join(work, "apply.js");
      fs.writeFileSync(helper, `const fs=require("fs"),path=require("path"),{spawn}=require("child_process");
const [pid,stage,root,exe]=process.argv.slice(2);
const alive=()=>{try{process.kill(Number(pid),0);return true}catch{return false}};
(async()=>{for(let i=0;i<150&&alive();i++)await new Promise(r=>setTimeout(r,200));
await new Promise(r=>setTimeout(r,500));
let err=null;for(let t=0;t<10;t++){try{fs.cpSync(stage,root,{recursive:true,force:true});err=null;break}catch(e){err=e;await new Promise(r=>setTimeout(r,700))}}
if(process.env.SB_UPDATE_NORELAUNCH)process.exit(err?1:0);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
spawn(exe,[root],{detached:true,stdio:"ignore",env}).unref();process.exit(0)})();`);
      state.status = "restarting"; push();
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
      spawn(process.execPath, [helper, String(process.pid), stage, process.env.SB_UPDATE_ROOT || root, process.execPath], { detached: true, stdio: "ignore", env, windowsHide: true }).unref();
      setTimeout(() => app.quit(), 400);
      return true;
    } catch (e) { state.status = "idle"; state.error = String(e && e.message ? e.message : e).slice(0, 200); push(); return false; }
  }
  ipcMain.handle("update:install", async () => {
    if (auto) { if (state.status === "ready") { auto.quitAndInstall(); return true; } state.installWhenReady = true; push(); return true; }
    return applyBundle();
  });
  ipcMain.handle("update:changelog", () => { try { return fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"); } catch { return ""; } });

  const enabled = () => (getSettings() || {}).autoUpdate !== false;
  setTimeout(() => { if (enabled()) check(false); }, 2500);
  setInterval(() => { if (enabled()) check(false); }, 20 * 60 * 1000).unref();
  return { check, state };
}

module.exports = { init, newer };

import json, re
base = 'D:/Tools/secondbrain/'
def rd(p): return open(base + p, encoding='utf8').read()
def wr(p, s): open(base + p, 'w', encoding='utf8').write(s)

# ---- main ----
m = rd('src/main/main.js')
m = m.replace('const ops = require("./vault-ops");', 'const ops = require("./vault-ops");\nconst updater = require("./updater");', 1)
m = m.replace('createWindow(); });', 'createWindow(); updater.init({ app, ipcMain, send, root: ROOT, getSettings: () => state.settings }); });', 1)
wr('src/main/main.js', m)

pl = rd('src/main/preload.js')
pl = pl.replace('  fsops:', '  updates: { check: inv("update:check"), state: inv("update:state"), install: inv("update:install"), changelog: inv("update:changelog") },\n  fsops:', 1)
wr('src/main/preload.js', pl)

# ---- package.json ----
pkg = json.loads(rd('package.json'))
pkg['version'] = '0.3.0'
pkg['repository'] = {'type': 'git', 'url': 'https://github.com/illegaltrac/SecondBrain.git'}
pkg['build']['publish'] = [{'provider': 'github', 'owner': 'illegaltrac', 'repo': 'SecondBrain'}]
if 'CHANGELOG.md' not in pkg['build']['files']:
    pkg['build']['files'].append('CHANGELOG.md')
wr('package.json', json.dumps(pkg, indent=2) + '\n')

# ---- release workflow: publishes installers + latest.yml (what electron-updater reads) ----
wr('.github/workflows/release.yml', '''name: Release
on:
  push:
    tags: ["v*"]
permissions:
  contents: write
jobs:
  build:
    strategy:
      matrix:
        os: [windows-latest, macos-latest, ubuntu-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npm test
      - run: npm run build
      - name: Build and publish the release (installers + auto-update files)
        run: npx electron-builder --publish always
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - name: Use the CHANGELOG section as the release notes
        if: matrix.os == 'ubuntu-latest'
        shell: bash
        run: |
          V="${GITHUB_REF_NAME#v}"
          awk -v v="$V" '$0 ~ "^## "v"( |$)" {f=1; next} f && /^## / {exit} f' CHANGELOG.md > notes.md
          [ -s notes.md ] || echo "See CHANGELOG.md" > notes.md
          gh release edit "$GITHUB_REF_NAME" --notes-file notes.md --draft=false
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
''')

# ---- changelog: cut a 0.3.0 section ----
c = rd('CHANGELOG.md')
c = c.replace('## Unreleased\n', '## 0.3.0\n', 1)
c = c.replace('- Galaxy form reworked into two spiral arms.', '- Galaxy form reworked into two spiral arms.\n- Auto-update: the app checks the GitHub release (every 6 hours, switch in Settings > About), downloads new versions in the background and offers "Restart to update". A "What\'s new" window shows the update log.', 1)
wr('CHANGELOG.md', c)

# ---- renderer ----
h = rd('index.html')
h = h.replace('<span id="st-right"></span>', '<span id="st-right"></span><button id="upd-chip" class="ib" hidden></button>', 1)
wr('index.html', h)

a = rd('app.js')
a = a.replace('// ---------- colour wheel ----------', r'''// ---------- updates + update log ----------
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
  else if (s.status === "downloading") { chip.hidden = false; chip.textContent = "Downloading update " + s.progress + "%"; chip.className = "ib upd"; }
  else if (s.available) { chip.hidden = false; chip.textContent = "Update " + s.latest + " available"; chip.className = "ib upd"; }
  else chip.hidden = true;
}
function openUpdate() {
  const s = UPD.s; if (!s) return;
  if (s.status === "ready") showUpdateLog("SecondBrain " + s.latest + " is ready", s.notes, [["Restart and update", () => sb.updates.install(), "primary"]]);
  else if (s.available && s.packaged) showUpdateLog("SecondBrain " + s.latest + " is downloading", s.notes);
  else if (s.available) showUpdateLog("SecondBrain " + s.latest + " is available", s.notes, [["Open the download page", () => sb.openExternal(s.url), "primary"]]);
  else showUpdateLog("You are up to date", "SecondBrain " + s.current + " is the latest version.");
}
$("#upd-chip").onclick = openUpdate;
sb.on("update:state", (s) => { const was = UPD.s && UPD.s.available; updateChip(s); if (s.available && !was && SET.toastAgent !== false) toast("SecondBrain " + s.latest + " is available", 5000); });
sb.updates.state().then(updateChip).catch(() => {});
// after an update, show what changed once
(async () => {
  const ver = S.info && S.info.version ? S.info.version : (await sb.appInfo()).version, last = store("sb-lastver", null);
  keep("sb-lastver", ver);
  if (last && last !== ver) { const md = mdSection(await sb.updates.changelog(), ver); if (md) showUpdateLog("What's new in " + ver, md); }
})().catch(() => {});

// ---------- colour wheel ----------''', 1)

a = a.replace('    b.append(group("Folders"));\n    b.append(row("App data"', r'''    b.append(group("Updates"));
    const us = UPD.s || {}; const stateText = us.available ? "Version " + us.latest + " is available." : us.latest ? "You are on the latest version." : "Not checked yet.";
    const upRow = mk("div", "ctl-row");
    upRow.append(btn("Check now", async () => { const s = await sb.updates.check(); updateChip(s); toast(s.error ? "Could not check: " + s.error : s.available ? "Version " + s.latest + " is available" : "You are up to date", 3500); renderSettings("about"); }), btn("Update log", async () => showUpdateLog("Update log", await sb.updates.changelog())));
    b.append(row("SecondBrain " + S.info.version, stateText, upRow));
    b.append(row("Check automatically", "Looks for new versions on GitHub every few hours. Installed copies download updates in the background.", toggleCtl((await sb.cfg.get()).autoUpdate !== false, (v) => sb.cfg.set({ autoUpdate: v }))));
    b.append(group("Folders"));
    b.append(row("App data"''', 1)
wr('app.js', a)

c = rd('style.css')
c += '''
/* updates */
#upd-chip.upd{color:var(--acc);border:1px solid rgba(var(--acc-rgb),.5);border-radius:999px;padding:1px 10px;font-size:12px}
#upd-chip.upd.ready{background:var(--acc);color:#1b1206;font-weight:700}
#upd-modal{position:fixed;inset:0;background:rgba(2,3,8,.6);display:flex;justify-content:center;align-items:flex-start;padding-top:10vh;z-index:95;animation:fadein .12s ease-out}
#upd-modal .box{width:min(620px,92vw);max-height:76vh;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line2);border-radius:16px;padding:18px 20px 14px;box-shadow:0 24px 70px #000}
#upd-modal h3{margin:0 0 10px;color:#fff}.upd-body{overflow:auto;line-height:1.6;color:var(--text)}.upd-body h2{font-size:15px;margin:4px 0 8px}.upd-body ul{padding-left:20px}
'''
wr('style.css', c)
print('updates patched')

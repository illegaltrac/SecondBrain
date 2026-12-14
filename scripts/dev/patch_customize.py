base = 'D:/Tools/secondbrain/src/renderer/'
def rd(p): return open(base + p, encoding='utf8').read()
def wr(p, s): open(base + p, 'w', encoding='utf8').write(s)
a = rd('app.js')

# --- defaults + section ---
a = a.replace('restoreTabs: true, newNoteFolder:', 'theme: {}, radius: 10, fontSize: 14, railLabels: true, hiddenRail: [], showRight: true, showTabs: true, customCss: "", restoreTabs: true, newNoteFolder:', 1)
a = a.replace('["appearance", "Appearance"], ["editor"', '["appearance", "Appearance"], ["customize", "Customize"], ["editor"', 1)
a = a.replace('["clusters", "Clusters"], ["timeline", "Timeline"]], (v) => saveBo("layout", v))', '["helix", "DNA helix"], ["globe", "Globe"]], (v) => saveBo("layout", v))', 1)

# --- apply ---
a = a.replace('''  document.body.style.zoom = String(SET.scale / 100);''', '''  applyTheme(r);
  document.body.style.zoom = String(SET.scale / 100);''', 1)
a = a.replace('function applySettings() {', r'''const THEME_KEYS = [["bg", "Background", "#08090b"], ["panel", "Panels and cards", "#0e1013"], ["text", "Text", "#e6e8ee"], ["muted", "Secondary text", "#9097a5"], ["line", "Borders", "#1d2128"], ["green", "Success colour", "#3dff9a"]];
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
function applySettings() {''', 1)

# --- the Customize panel ---
a = a.replace('  async editor(b) {', r'''  async customize(b) {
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
    const rails = [["notes", "Notes"], ["search", "Search"], ["dash", "Dashboard"], ["brain", "Brain"], ["chat", "Ask AI"], ["graph", "Hubs"]];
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
  async editor(b) {''', 1)
wr('app.js', a)

# --- css ---
c = rd('style.css')
c += '''
/* customization hooks */
button,input,textarea,select{border-radius:var(--r,10px)}
.cn-card,.pp-card,.cp-box,.toast,#dlg .box,#ctx,.mb-card,.mb-tile{border-radius:calc(var(--r,10px) + 4px)}
body.no-rail-labels .rb span{display:none}body.no-rail-labels .rb{padding:11px 0}
body.no-tabs #tabs{display:none}
#app.force-noright{grid-template-columns:76px var(--side-w,286px) minmax(0,1fr)}#app.force-noright #right{display:none}
.presets{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-bottom:10px}
.preset{display:flex;align-items:center;gap:4px;padding:10px;text-align:left}.preset i{width:16px;height:16px;border-radius:50%;border:1px solid rgba(255,255,255,.2);flex:none}.preset span{margin-left:6px;font-size:12.5px}
.swatch.big{width:34px;height:34px;border-radius:10px;border:1px solid var(--line2)}
.ctl-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.css-wrap small{display:block;color:var(--faint);margin-bottom:8px}
'''
wr('style.css', c)
print('customize patched')

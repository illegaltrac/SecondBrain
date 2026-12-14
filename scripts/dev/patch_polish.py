base = 'D:/Tools/secondbrain/src/renderer/'
c = open(base + 'ui/charts.ts', encoding='utf8').read()

# ---- shared tooltip + smooth path helpers ----
helpers = '''
/** One floating tooltip per chart card; position it from pointer events. */
function makeTip(parent: HTMLElement) {
  parent.style.position = "relative";
  const el = h("div", "mb-tip", undefined, parent); el.hidden = true;
  return {
    show(html: string, clientX: number, clientY: number) {
      el.innerHTML = html; el.hidden = false;
      const r = parent.getBoundingClientRect();
      let x = clientX - r.left + 14, y = clientY - r.top - el.offsetHeight - 10;
      if (x + el.offsetWidth > r.width) x = clientX - r.left - el.offsetWidth - 14;
      if (y < 0) y = clientY - r.top + 16;
      el.style.transform = `translate(${Math.max(0, x)}px,${y}px)`;
    },
    hide() { el.hidden = true; },
  };
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
const nice = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(Math.round(n)));

/** Monotone cubic path through points (no overshoot, so a growth curve never dips below its data). */
function smooth(p: [number, number][]) {
  const n = p.length; if (n < 3) return p.map((q, i) => `${i ? "L" : "M"}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join("");
  const dx: number[] = [], m: number[] = [], t: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h3 = dx[i] / 3;
    d += `C${(p[i][0] + h3).toFixed(1)} ${(p[i][1] + t[i] * h3).toFixed(1)} ${(p[i + 1][0] - h3).toFixed(1)} ${(p[i + 1][1] - t[i + 1] * h3).toFixed(1)} ${p[i + 1][0].toFixed(1)} ${p[i + 1][1].toFixed(1)}`;
  }
  return d;
}
'''
c = c.replace('function title(el: SVGElement, text: string) { sv("title", {}, el, text); }', 'function title(el: SVGElement, text: string) { sv("title", {}, el, text); }\n' + helpers, 1)

# ---- new area chart ----
a0 = c.index('export function areaChart(')
a1 = c.index('// ------------------------------------------------------------------ project timeline')
area = '''export function areaChart(parent: HTMLElement, pts: { t: number; notes: number; links: number }[]) {
  if (pts.length < 2) { h("div", "mb-empty-note", "Not enough history yet.", parent); return; }
  const W = 460, H = 190, L = 34, R = 10, T = 12, B = 24;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-area" }, parent);
  const defs = sv("defs", {}, svg);
  const tip = makeTip(parent);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const series: { key: "notes" | "links"; color: string; label: string }[] = [
    { key: "notes", color: "#e9a04b", label: "notes" },
    { key: "links", color: "#6fb8ff", label: "links" },
  ];
  const top = Math.max(...pts.map((p) => Math.max(p.notes, p.links)), 1);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  for (let g = 0; g <= 4; g++) {
    const yy = T + ((H - T - B) * g) / 4;
    sv("line", { x1: L, x2: W - R, y1: yy, y2: yy, class: "mb-gridline" + (g === 4 ? " base" : "") }, svg);
    sv("text", { x: L - 6, y: yy + 3, class: "mb-axis", "text-anchor": "end" }, svg, nice(top * (1 - g / 4)));
  }
  for (const s of series) {
    const id = `mbg${gradId++}`;
    const lg = sv("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    sv("stop", { offset: "0%", "stop-color": s.color, "stop-opacity": 0.34 }, lg);
    sv("stop", { offset: "100%", "stop-color": s.color, "stop-opacity": 0 }, lg);
    const line = smooth(pts.map((p) => [x(p.t), y(p[s.key])] as [number, number]));
    sv("path", { d: `${line}L${x(t1).toFixed(1)} ${H - B}L${x(t0).toFixed(1)} ${H - B}Z`, fill: `url(#${id})`, class: "mb-area-fill" }, svg);
    sv("path", { d: line, fill: "none", stroke: s.color, "stroke-width": 2.2, pathLength: 1, class: "mb-draw", "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
  }
  const fmt = (t: number) => `${MONTHS[new Date(t).getMonth()]} ${new Date(t).getFullYear()}`;
  sv("text", { x: L, y: H - 6, class: "mb-axis" }, svg, fmt(t0));
  sv("text", { x: W - R, y: H - 6, class: "mb-axis", "text-anchor": "end" }, svg, fmt(t1));
  // hover: vertical guide, a dot on each line and a tooltip with the exact numbers
  const guide = sv("line", { y1: T, y2: H - B, class: "mb-guide" }, svg); guide.style.display = "none";
  const dots = series.map((s) => { const d = sv("circle", { r: 4.5, fill: s.color, class: "mb-hdot" }, svg); d.style.display = "none"; return d; });
  const hit = sv("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e: Event) => {
    const pe = e as PointerEvent, box = svg.getBoundingClientRect();
    const px = ((pe.clientX - box.left) / box.width) * W;
    let best = 0, bd = Infinity;
    pts.forEach((p, i) => { const d = Math.abs(x(p.t) - px); if (d < bd) { bd = d; best = i; } });
    const p = pts[best];
    guide.setAttribute("x1", String(x(p.t))); guide.setAttribute("x2", String(x(p.t))); guide.style.display = "";
    dots.forEach((d, i) => { d.setAttribute("cx", String(x(p.t))); d.setAttribute("cy", String(y(p[series[i].key]))); d.style.display = ""; });
    const dt = new Date(p.t);
    tip.show(`<b>${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}</b>` + series.map((s) => `<span><i style="background:${s.color}"></i>${p[s.key].toLocaleString()} ${s.label}</span>`).join(""), pe.clientX, pe.clientY);
  });
  hit.addEventListener("pointerleave", () => { guide.style.display = "none"; dots.forEach((d) => (d.style.display = "none")); tip.hide(); });
  const legend = h("div", "mb-legend", undefined, parent);
  for (const s of series) {
    const item = h("span", "mb-legend-item", undefined, legend);
    const d = h("i", "mb-dot", undefined, item); d.style.background = s.color;
    h("span", "mb-legend-text", `${pts[pts.length - 1][s.key].toLocaleString()} ${s.label}`, item);
  }
  h("span", "mb-legend-text", "cumulative, by when each note was last written", legend);
}

'''
c = c[:a0] + area + c[a1:]

# ---- timeline: amber bars, rounded, tooltip ----
t0i = c.index('export function timeline(')
tl = '''export function timeline(parent: HTMLElement, items: { t: number; title: string }[], days = 42) {
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const counts = new Array(days).fill(0) as number[];
  const names: string[][] = Array.from({ length: days }, () => []);
  for (const it of items) {
    const d = new Date(it.t); d.setHours(0, 0, 0, 0);
    const idx = days - 1 - Math.round((end.getTime() - d.getTime()) / 86400000);
    if (idx >= 0 && idx < days) { counts[idx]++; names[idx].push(it.title); }
  }
  const max = Math.max(1, ...counts);
  const W = 460, H = 120, B = 20;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-tl" }, parent);
  const defs = sv("defs", {}, svg);
  const lg = sv("linearGradient", { id: "mbtl", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  sv("stop", { offset: "0%", "stop-color": "#f6c37e" }, lg); sv("stop", { offset: "100%", "stop-color": "#e9a04b", "stop-opacity": 0.55 }, lg);
  const tip = makeTip(parent);
  const bw = W / days;
  sv("line", { x1: 0, x2: W, y1: H - B, y2: H - B, class: "mb-gridline base" }, svg);
  counts.forEach((c0, i) => {
    const hh = c0 ? Math.max(6, (c0 / max) * (H - B - 10)) : 2;
    const r = sv("rect", { x: i * bw + 1.5, y: H - B - hh, width: bw - 3, height: hh, rx: Math.min(3, (bw - 3) / 2), fill: c0 ? "url(#mbtl)" : "#1a1e27", class: "mb-bar-grow", style: `animation-delay:${i * 12}ms` }, svg);
    const d = new Date(end); d.setDate(end.getDate() - (days - 1 - i));
    r.addEventListener("pointermove", (e: Event) => {
      const pe = e as PointerEvent;
      tip.show(`<b>${d.getDate()} ${MONTHS[d.getMonth()]}</b><span>${c0} note${c0 === 1 ? "" : "s"} changed</span>` + names[i].slice(0, 5).map((n) => `<em>${esc(n)}</em>`).join("") + (names[i].length > 5 ? `<em>+${names[i].length - 5} more</em>` : ""), pe.clientX, pe.clientY);
    });
    r.addEventListener("pointerleave", () => tip.hide());
  });
  const a = new Date(end); a.setDate(end.getDate() - (days - 1));
  sv("text", { x: 0, y: H - 5, class: "mb-axis" }, svg, `${MONTHS[a.getMonth()]} ${a.getDate()}`);
  sv("text", { x: W, y: H - 5, class: "mb-axis", "text-anchor": "end" }, svg, "today");
}
'''
c = c[:t0i] + tl + c[c.index('\n\nexport function miniGraph') if '\n\nexport function miniGraph' in c else c.index('export function miniGraph') - 0:]
open(base + 'ui/charts.ts', 'w', encoding='utf8').write(c)

# ---- heatmap: tooltips via shared helper, accent colours ----
c = open(base + 'ui/charts.ts', encoding='utf8').read()
c = c.replace('const LEVEL = ["#0b1224", "#0f4a3c", "#14805c", "#22c585", "#46ffa5"];', 'const LEVEL = ["#161a21", "#5a3d17", "#9a6420", "#e9a04b", "#ffd08a"];')
c = c.replace('''  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-heat", preserveAspectRatio: "xMinYMid meet" }, parent);''', '''  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-heat", preserveAspectRatio: "xMinYMid meet" }, parent);
  const tip = makeTip(parent);''', 1)
c = c.replace('''      title(r, `${c} note${c === 1 ? "" : "s"} edited on ${dayKey(date)}`);''', '''      const label = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
      r.addEventListener("pointermove", (e: Event) => { const pe = e as PointerEvent; tip.show(`<b>${label}</b><span>${c} note${c === 1 ? "" : "s"} edited</span>`, pe.clientX, pe.clientY); });
      r.addEventListener("pointerleave", () => tip.hide());''', 1)
c = c.replace('rx: 2.5,', 'rx: 3,', 1)
open(base + 'ui/charts.ts', 'w', encoding='utf8').write(c)

# ---- chart css ----
b = open(base + 'ui/brain.css', encoding='utf8').read()
b += '''
/* ---- chart polish ---- */
.mb-tip{position:absolute;left:0;top:0;z-index:20;pointer-events:none;min-width:120px;max-width:260px;background:rgba(14,16,19,.96);border:1px solid var(--line2,#2c313b);border-radius:10px;padding:8px 11px;box-shadow:0 10px 30px rgba(0,0,0,.6);font-size:12px;line-height:1.45;transition:transform .06s linear}
.mb-tip b{display:block;color:#fff;font-weight:600;margin-bottom:2px}
.mb-tip span{display:flex;align-items:center;gap:7px;color:var(--mb-text)}
.mb-tip span i{width:8px;height:8px;border-radius:50%;flex:none}
.mb-tip em{display:block;font-style:normal;color:var(--mb-muted);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mb-guide{stroke:rgba(255,255,255,.28);stroke-width:1;stroke-dasharray:3 3;pointer-events:none}
.mb-hdot{stroke:#0e1013;stroke-width:2;pointer-events:none}
.mb-gridline{stroke:rgba(255,255,255,.06);stroke-dasharray:2 4}.mb-gridline.base{stroke:rgba(255,255,255,.14);stroke-dasharray:none}
.mb-axis{font-size:10px;font-family:var(--ui-font,"Segoe UI",system-ui,sans-serif);fill:var(--mb-faint)}
.mb-heat-cell{transition:filter .12s}.mb-heat-cell:hover{stroke:#fff;stroke-width:1.2;filter:brightness(1.25)}
.mb-tag{padding:6px 8px;border-radius:8px;transition:background .15s}.mb-tag:hover{background:rgba(255,255,255,.04)}
.mb-tag-track{height:8px;background:rgba(255,255,255,.06);border-radius:5px}.mb-tag-fill{border-radius:5px}
.mb-tile{transition:transform .18s cubic-bezier(.2,.7,.2,1),border-color .18s,box-shadow .18s}
.mb-tile:hover{transform:translateY(-2px);border-color:var(--mb-line-strong);box-shadow:0 10px 26px rgba(0,0,0,.45)}
.mb-card{transition:border-color .2s}.mb-card:hover{border-color:var(--mb-line-strong)}
.mb-card-title{font-size:11px;letter-spacing:.1em}
.mb-link{transition:background .12s,transform .12s}.mb-link:active{transform:scale(.99)}
.mb-sun-arc{transition:opacity .15s,filter .15s}.mb-sun-arc:hover{filter:brightness(1.18)}
'''
open(base + 'ui/brain.css', 'w', encoding='utf8').write(b)

# ---- app-wide UI polish (appended last so it wins) ----
s = open(base + 'style.css', encoding='utf8').read()
s += '''
/* ================= polish pass ================= */
:root{--ease:cubic-bezier(.2,.7,.2,1);--r:10px}
html{font-size:clamp(13px,.55vw + 9px,15px)}
body{font-size:1rem;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;font-feature-settings:"cv11","ss01"}
button{border-radius:var(--r);padding:.4em .95em;transition:background .18s var(--ease),border-color .18s var(--ease),transform .16s var(--ease),box-shadow .18s var(--ease),color .18s}
button:hover{transform:translateY(-1px);box-shadow:0 4px 14px rgba(0,0,0,.35)}
button:not(:disabled):active{transform:translateY(0) scale(.96);box-shadow:none;transition-duration:.06s}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid rgba(var(--acc-rgb),.55);outline-offset:2px}
button.primary,#side-foot button{background:var(--acc);color:#1b1206;border-color:transparent;font-weight:700}
button.primary:hover,#side-foot button:hover{filter:brightness(1.08);background:var(--acc)}
input,textarea,select{border-radius:var(--r);transition:border-color .18s,box-shadow .18s,background .18s}
input:focus,textarea:focus,select:focus{box-shadow:0 0 0 3px rgba(var(--acc-rgb),.16)}
.rb{transition:background .18s var(--ease),color .18s,transform .16s var(--ease)}.rb:hover{background:rgba(255,255,255,.05);color:var(--text);transform:none;box-shadow:none}
.rb:active{transform:scale(.93)}.rb svg{transition:transform .2s var(--ease)}.rb:hover svg{transform:scale(1.1)}
#sidetabs button,#toolbar button{transform:none;box-shadow:none}
.node,.res,.act,.srow{border-radius:7px}
.node:active,.res:active{transform:scale(.995)}
/* text always fits: long names truncate, containers shrink instead of overflowing */
.node>span:last-child,.res b,.res small,#crumb,.mb-link-label,.tab span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#side,#main,#right,.view,.mb-main,.mb-card,.mb-card-body{min-width:0}
#preview,.msg,.pp-card,.mb-card{overflow-wrap:anywhere}
#preview{font-size:clamp(14px,.35vw + 12px,17px);line-height:1.7}
h1,h2,h3{text-wrap:balance}p,li{text-wrap:pretty}
.mb-h1{font-size:clamp(18px,1.4vw + 10px,26px)}
.mb-tile-n{font-size:clamp(22px,1.4vw + 12px,30px)}
.mb-tiles{grid-template-columns:repeat(auto-fit,minmax(clamp(120px,14vw,180px),1fr))}
.mb-cols{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
.mb-card{border-radius:14px;padding:16px 18px 18px}
.mb-svg{max-width:100%}
.mb-tag{grid-template-columns:22px minmax(60px,26%) 1fr 44px}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:#262b35;border-radius:8px;border:2px solid transparent;background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:#363d4a;background-clip:padding-box;border:2px solid transparent}
::selection{background:rgba(var(--acc-rgb),.3)}
@keyframes viewin2{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.view:not([hidden]){animation:viewin2 .28s var(--ease)}
'''
open(base + 'style.css', 'w', encoding='utf8').write(s)
print('polished')

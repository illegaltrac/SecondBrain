// Home (widgets) and Universe (particle galaxy). Plain DOM + canvas, loaded on first use.
const el = (tag, cls, text, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.append(e); return e; };
import { drawShape } from "./shapes";
const NOTE_RE = /\.(md|markdown)$/i;

// ---------- categories: top-level folders, each with a stable colour ----------
export function catOf(path) { const i = path.indexOf("/"); return i < 0 ? "(root)" : path.slice(0, i); }
export function hue(name) { let h = 7; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return (h * 47) % 360; }
export function catColor(name, l = 62) { return `hsl(${hue(name)} 78% ${l}%)`; }
export function categories(recs) {
  const m = new Map();
  for (const r of recs) { const c = catOf(r.path); let o = m.get(c); if (!o) m.set(c, (o = { name: c, count: 0, last: 0, words: 0 })); o.count++; o.words += r.words || 0; if (r.mtime > o.last) o.last = r.mtime; }
  return [...m.values()].sort((a, b) => b.count - a.count);
}
const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 172800) return Math.round(s / 3600) + " h ago"; if (s < 5184000) return Math.round(s / 86400) + " d ago"; return Math.round(s / 2592000) + " mo ago"; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------- weather (Open-Meteo, no key; only when you set a city) ----------
const WX = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 61: "Rain", 63: "Rain", 65: "Heavy rain", 71: "Snow", 73: "Snow", 75: "Heavy snow", 80: "Showers", 81: "Showers", 82: "Heavy showers", 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm" };
async function loadWeather(city) {
  const g = await (await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(city))).json();
  const p = g.results && g.results[0]; if (!p) throw new Error("city not found");
  const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`)).json();
  return { place: p.name, t: Math.round(w.current.temperature_2m), code: w.current.weather_code, wind: Math.round(w.current.wind_speed_10m), hi: Math.round(w.daily.temperature_2m_max[0]), lo: Math.round(w.daily.temperature_2m_min[0]), unit: w.current_units.temperature_2m };
}

// ================= HOME =================
export function renderHome(root, ctx) {
  root.replaceChildren(); root.className = "hm-root hm-float";
  const disposers = [], recs = ctx.recs, hide = widgetsHidden();
  const colL = el("div", "hm-col hm-colL", null, root), colR = el("div", "hm-col hm-colR", null, root), dock = el("div", "hm-dock", null, root);
  const card = (col, title) => { const c = el("section", "hm-card", null, col); if (hide.has(title)) c.style.display = "none"; el("div", "hm-title", title, c); return el("div", "hm-body", null, c); };

  // top right: the one loud control
  const top = el("div", "hm-topright", null, root);
  const rec = el("button", "hm-rec", "Record", top); rec.title = "Quick capture (Ctrl+Alt+R)"; rec.onclick = () => ctx.record();

  // left: today + AI activity
  const today = card(colL, "Today");
  const startOf = new Date(); startOf.setHours(0, 0, 0, 0);
  const touched = recs.filter((r) => r.mtime >= startOf.getTime()).sort((a, b) => b.mtime - a.mtime);
  const have = ctx.exists(ctx.dailyPath(new Date()));
  const tb = el("button", "hm-line", have ? "Open today's note" : "Start today's note", today); tb.onclick = () => ctx.openDaily(new Date());
  touched.slice(0, 4).forEach((r) => { const a = el("button", "hm-line hm-sub", null, today); el("span", null, r.title, a); el("small", null, ago(r.mtime), a); a.onclick = () => ctx.open(r.path); });
  if (!touched.length) el("div", "hm-dim", "Nothing edited yet today.", today);

  const af = card(colL, "AI activity"), feed = el("div", "hm-feed", null, af);
  const VERB = { read: "reading", search: "searched", write: "wrote" };
  const drawFeed = () => {
    feed.replaceChildren(); const list = ctx.activity();
    if (!list.length) { el("div", "hm-dim", "Quiet. Your AI shows up here when it reads the vault.", feed); return; }
    list.slice(0, 5).forEach((ev) => { const r = el("button", "hm-line", null, feed); const t = el("span", null, `${ev.who} ${VERB[ev.kind] || ev.kind}${ev.paths[0] ? " " + ev.paths[0].split("/").pop().replace(NOTE_RE, "") : ""}`, r); void t; el("small", null, ago(ev.t), r); if (ev.paths[0]) r.onclick = () => ctx.open(ev.paths[0]); });
  };
  drawFeed(); disposers.push(ctx.onActivity(drawFeed));
  const ft = setInterval(drawFeed, 20000); disposers.push(() => clearInterval(ft));

  // right: calendar, weather, recent
  const cal = card(colR, "Calendar");
  const view = new Date(); view.setDate(1);
  const byDay = new Map(); for (const r of recs) { const k = ymd(new Date(r.mtime)); (byDay.get(k) || byDay.set(k, []).get(k)).push(r); }
  const drawCal = () => {
    cal.replaceChildren();
    const nav = el("div", "hm-calnav", null, cal), pv = el("button", "hm-ib", "<", nav); el("b", null, view.toLocaleDateString([], { month: "long", year: "numeric" }), nav); const nx = el("button", "hm-ib", ">", nav);
    pv.onclick = () => { view.setMonth(view.getMonth() - 1); drawCal(); }; nx.onclick = () => { view.setMonth(view.getMonth() + 1); drawCal(); };
    const g = el("div", "hm-calgrid", null, cal); ["M", "T", "W", "T", "F", "S", "S"].forEach((d) => el("i", "hm-dow", d, g));
    const first = (view.getDay() + 6) % 7, days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate(), now = ymd(new Date());
    for (let i = 0; i < first; i++) el("span", "hm-day off", "", g);
    for (let d = 1; d <= days; d++) { const key = ymd(new Date(view.getFullYear(), view.getMonth(), d)), n = (byDay.get(key) || []).length; const b = el("button", "hm-day" + (key === now ? " now" : "") + (n ? " has" : ""), String(d), g); if (n) b.style.setProperty("--lvl", Math.min(1, 0.3 + n / 14)); b.title = n ? `${n} note${n > 1 ? "s" : ""} edited` : ""; b.onclick = () => ctx.go("calendar"); }
  };
  drawCal();

  const wx = card(colR, "Weather");
  const drawWx = async () => {
    wx.replaceChildren(); const city = ctx.getCity();
    if (!city) { const f = el("form", "hm-city", null, wx); const i = el("input", null, null, f); i.placeholder = "City"; el("button", "hm-line hm-go", "Get weather", f); f.onsubmit = (e) => { e.preventDefault(); if (i.value.trim()) { ctx.setCity(i.value.trim()); drawWx(); } }; return; }
    el("div", "hm-dim", "Loading...", wx);
    try { const w = await loadWeather(city); wx.replaceChildren(); const r = el("div", "hm-wxrow", null, wx); el("div", "hm-temp", `${w.t}°`, r); const t = el("div", null, null, r); el("div", "hm-big", WX[w.code] || "Weather", t); el("div", "hm-dim", `${w.place}, high ${w.hi}°, low ${w.lo}°`, t); }
    catch (e) { wx.replaceChildren(); el("div", "hm-dim", "Could not load weather: " + (e.message || e), wx); const ch = el("button", "hm-line", "Change city", wx); ch.onclick = () => { ctx.setCity(""); drawWx(); }; }
  };
  drawWx();

  const rc = card(colR, "Recent notes");
  [...recs].sort((a, b) => b.mtime - a.mtime).slice(0, 5).forEach((r) => { const a = el("button", "hm-line", null, rc); el("span", null, r.title, a); el("small", null, ago(r.mtime), a); a.onclick = () => ctx.open(r.path); });

  // bottom centre: the date, and one box to ask your vault
  const d = new Date();
  const hl = el("div", "hm-dockhead", null, dock); const dt = el("div", "hm-date", null, hl), tm = el("div", "hm-time", null, hl);
  const tick = () => { const n = new Date(); dt.textContent = n.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }); tm.textContent = n.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
  tick(); const ct = setInterval(tick, 15000); disposers.push(() => clearInterval(ct)); void d;
  const f = el("form", "hm-ask", null, dock), inp = el("input", null, null, f); inp.placeholder = `Ask your vault about ${recs.length.toLocaleString()} notes`; inp.spellcheck = false;
  const go = el("button", "hm-askgo", "Ask", f); go.type = "submit";
  f.onsubmit = (e) => { e.preventDefault(); const q = inp.value.trim(); if (q) ctx.ask(q); else ctx.go("chat"); };

  return { dispose() { disposers.forEach((fn) => { try { fn(); } catch { /* ignore */ } }); } };
}

// ================= UNIVERSE =================
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
function sprite(color) { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, color); gr.addColorStop(0.5, color.replace("hsl(", "hsla(").replace(")", " / .25)")); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; }

export function renderUniverse(root, ctx) {
  root.replaceChildren(); root.className = "un-root";
  const cv = el("canvas", "un-canvas", null, root), g = cv.getContext("2d");
  const cats = categories(ctx.recs), off = new Set();
  // lay the categories out on a golden-angle spiral, notes scatter around their centre
  const pos = new Map(), GA = 2.39996, subs = new Map();
  const subOf = (path) => { const a = path.split("/"); return a.length > 2 ? a[0] + "/" + a[1] : a[0]; };
  for (const r of ctx.recs) { const k = subOf(r.path); subs.set(k, (subs.get(k) || 0) + 1); }
  // categories sit on a wide golden-angle spiral; each folder inside becomes its own star cluster around its category
  const catSubs = new Map(); for (const [k, n] of subs) { const c = catOf(k); (catSubs.get(c) || catSubs.set(c, []).get(c)).push([k, n]); }
  let catR = 0;
  cats.forEach((c, i) => { const list = catSubs.get(c.name) || [], rr = 90 + Math.sqrt(list.length) * 140 + Math.sqrt(c.count) * 6; catR = Math.max(catR, rr); });
  cats.forEach((c, i) => {
    const R = catR * 0.8 * Math.sqrt(i + 0.5), a = i * GA, cx = Math.cos(a) * R, cy = Math.sin(a) * R * 0.66, list = catSubs.get(c.name) || [], ring = 70 + Math.sqrt(list.length) * 120;
    list.sort((x, y) => y[1] - x[1]).forEach(([k, n], j) => { const rn = rng(hash(k)), ang = j * GA + rn(), rad = j === 0 ? 0 : ring * Math.sqrt(j / list.length + 0.15); pos.set(k, { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad * 0.7, spread: 12 + Math.sqrt(n) * 4.6 }); });
    pos.set(c.name, { x: cx, y: cy - ring * 0.9 - 40, spread: ring * 0.6 });
  });
  const nodes = ctx.recs.map((r) => {
    const c = catOf(r.path), p = pos.get(subOf(r.path)), rn = rng(hash(r.path)), ang = rn() * 6.2832, rad = Math.pow(rn(), 0.65) * p.spread, tw = rn() * 6.28;
    return { path: r.path, title: r.title, cat: c, x: p.x + Math.cos(ang) * rad, y: p.y + Math.sin(ang) * rad * 0.8, w: 0.6 + Math.min(1.6, Math.log10(2 + (r.links || 0) + (r.words || 0) / 400)), tw, links: r.links || 0 };
  });
  // each category's real centre and radius, from where its stars ended up
  { const acc = new Map(); for (const n of nodes) { const o = acc.get(n.cat) || acc.set(n.cat, { x: 0, y: 0, n: 0, pts: [] }).get(n.cat); o.x += n.x; o.y += n.y; o.n++; o.pts.push(n); }
    for (const [c, o] of acc) { const cx = o.x / o.n, cy = o.y / o.n, d = o.pts.map((q) => Math.hypot(q.x - cx, q.y - cy)).sort((u, v) => u - v); pos.set(c, { x: cx, y: cy, spread: Math.max(16, d[Math.floor(d.length * 0.9)] || 16) }); } }
  const sprites = new Map(cats.map((c) => [c.name, sprite(catColor(c.name, 66))]));
  const byPath = new Map(nodes.map((n, i) => [n.path, i]));
  let W = 0, H = 0, dpr = 1;
  const cam = { x: 0, y: 0, z: 0.3, tx: 0, ty: 0, tz: 0.3 };
  { let mx = 0, my = 0, n = 0; for (const q of pos.values()) { mx += q.x; my += q.y; n++; } cam.x = cam.tx = mx / Math.max(1, n); cam.y = cam.ty = my / Math.max(1, n); }
  const fit = () => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const n of nodes) { if (n.x < x0) x0 = n.x; if (n.x > x1) x1 = n.x; if (n.y < y0) y0 = n.y; if (n.y > y1) y1 = n.y; } const w = Math.max(200, x1 - x0), h = Math.max(200, y1 - y0); cam.x = cam.tx = (x0 + x1) / 2; cam.y = cam.ty = (y0 + y1) / 2; cam.z = cam.tz = Math.max(0.12, Math.min(1.2, 0.86 * Math.min(W / w, H / h))); };
  const resize = () => { const r = root.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height; cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); };
  resize(); fit(); const ro = new ResizeObserver(resize); ro.observe(root);
  const toScr = (x, y) => [(x - cam.x) * cam.z + W / 2, (y - cam.y) * cam.z + H / 2];
  let hover = -1, drag = null, mx = 0, my = 0, raf = 0, last = 0, alive = true, agent = new Map();
  const tip = el("div", "un-tip", null, root); tip.hidden = true;

  // legend
  const leg = el("div", "un-legend", null, root);
  el("div", "un-leg-h", "Categories", leg);
  cats.slice(0, 18).forEach((c) => { const b = el("button", "un-chip", null, leg); b.style.setProperty("--c", catColor(c.name)); el("i", null, null, b); el("span", null, c.name, b); el("em", null, String(c.count), b); b.onclick = () => { if (off.has(c.name)) off.delete(c.name); else off.add(c.name); b.classList.toggle("off", off.has(c.name)); }; b.ondblclick = () => { const p = pos.get(c.name); cam.tx = p.x; cam.ty = p.y; cam.tz = Math.max(0.4, Math.min(2.2, 260 / p.spread)); }; });
  const hint = el("div", "un-hint", "Drag to pan, scroll to zoom, click a star to open it, double-click a category to fly there", root);
  setTimeout(() => hint.classList.add("fade"), 5000);

  const frame = (t) => {
    if (!alive) return; raf = requestAnimationFrame(frame);
    if (document.hidden || root.offsetParent === null) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    cam.x += (cam.tx - cam.x) * Math.min(1, dt * 5); cam.y += (cam.ty - cam.y) * Math.min(1, dt * 5); cam.z += (cam.tz - cam.z) * Math.min(1, dt * 6);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = "source-over";
    const bg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7); bg.addColorStop(0, "#0d0f18"); bg.addColorStop(1, "#05060a"); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    const secs = t / 1000, small = cam.z < 0.35 ? 0.65 : 1;
    // nebula glow per category
    cats.forEach((c) => { if (off.has(c.name)) return; const p = pos.get(c.name), [sx, sy] = toScr(p.x, p.y), r = p.spread * 2.8 * cam.z; if (sx < -r || sy < -r || sx > W + r || sy > H + r) return; g.globalAlpha = 0.09; g.drawImage(sprites.get(c.name), sx - r, sy - r, r * 2, r * 2); });
    g.globalAlpha = 1;
    // links of the hovered star
    if (hover >= 0 && ctx.links) { const a = nodes[hover], [ax, ay] = toScr(a.x, a.y); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1; for (const to of ctx.links(a.path).slice(0, 40)) { const j = byPath.get(to); if (j == null) continue; const [bx, by] = toScr(nodes[j].x, nodes[j].y); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); } }
    const mArea = Math.max(1, nodes.length / 9000);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]; if (off.has(n.cat)) continue;
      const [sx, sy] = toScr(n.x, n.y); if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
      if (cam.z < 0.5 && mArea > 1 && (i % Math.ceil(mArea * (0.5 / cam.z))) !== 0 && n.links < 3) continue;
      const tw = 0.75 + 0.25 * Math.sin(secs * 1.6 + n.tw), ag = agent.get(n.path);
      let s = (2.2 + n.w * 2.4) * Math.pow(cam.z, 0.6) * small * (i === hover ? 2.2 : 1);
      if (ag) { s *= 2 + Math.sin(secs * 8) * 0.6; }
      g.globalAlpha = Math.min(1, tw * (i === hover ? 1 : 0.5));
      g.drawImage(sprites.get(n.cat), sx - s * 2, sy - s * 2, s * 4, s * 4);
    }
    g.globalAlpha = 1;
    for (const [p, until] of agent) if (until < Date.now()) agent.delete(p);
    if (cam.z > 1.1) { g.globalCompositeOperation = "source-over"; g.fillStyle = "rgba(230,232,238,.8)"; g.font = "11px system-ui"; let shown = 0; for (let i = 0; i < nodes.length && shown < 60; i++) { const n = nodes[i]; if (off.has(n.cat)) continue; const [sx, sy] = toScr(n.x, n.y); if (sx < 0 || sy < 0 || sx > W || sy > H) continue; g.fillText(n.title.slice(0, 26), sx + 8, sy + 3); shown++; } }
    // category names
    g.globalCompositeOperation = "source-over"; g.textAlign = "center"; g.font = "600 12px system-ui";
    cats.forEach((c) => { if (off.has(c.name)) return; const p = pos.get(c.name), [sx, sy] = toScr(p.x, p.y - p.spread * 1.05 - 6); if (sx < 0 || sy < 0 || sx > W || sy > H) return; g.fillStyle = catColor(c.name, 74); g.globalAlpha = cam.z > 1.6 ? 0.45 : 0.9; g.fillText(c.name.toUpperCase(), sx, sy); });
    g.globalAlpha = 1; g.textAlign = "left";
  };
  raf = requestAnimationFrame(frame);

  const pick = () => {
    let best = -1, bd = 14 * 14;
    for (let i = 0; i < nodes.length; i++) { const n = nodes[i]; if (off.has(n.cat)) continue; const [sx, sy] = toScr(n.x, n.y), dx = sx - mx, dy = sy - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  };
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false }; });
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top;
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; cam.tx = cam.x = drag.cx - dx / cam.z; cam.ty = cam.y = drag.cy - dy / cam.z; return; }
    hover = pick();
    if (hover >= 0) { const n = nodes[hover]; tip.hidden = false; tip.style.left = Math.min(W - 230, mx + 14) + "px"; tip.style.top = my + 14 + "px"; tip.innerHTML = ""; el("b", null, n.title, tip); el("small", null, n.path, tip); cv.style.cursor = "pointer"; } else { tip.hidden = true; cv.style.cursor = "grab"; }
  });
  cv.addEventListener("pointerup", () => { if (drag && !drag.moved && hover >= 0) ctx.open(nodes[hover].path); drag = null; });
  cv.addEventListener("wheel", (e) => { e.preventDefault(); const k = Math.exp(-e.deltaY * 0.0012), nz = Math.max(0.12, Math.min(6, cam.tz * k)); const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, wx = (px - W / 2) / cam.z + cam.x, wy = (py - H / 2) / cam.z + cam.y; cam.tz = cam.z = nz; cam.tx = cam.x = wx - (px - W / 2) / nz; cam.ty = cam.y = wy - (py - H / 2) / nz; }, { passive: false });
  cv.style.cursor = "grab";

  return {
    markAgent(paths) { for (const p of paths) { agent.set(p, Date.now() + 6000); } const i = byPath.get(paths[0]); if (i != null) { cam.tx = nodes[i].x; cam.ty = nodes[i].y; } },
    dispose() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); root.replaceChildren(); },
  };
}

// ================= Quick capture (Record) =================
export function openRecord(ctx) {
  const ov = el("div", "rc-ov", null, document.body);
  const box = el("div", "rc-box", null, ov);
  el("h3", null, "Quick capture", box); el("p", null, `Goes into today's note (${ctx.dailyPath(new Date())}) with the time.`, box);
  const ta = el("textarea", "rc-ta", null, box); ta.placeholder = "Type or dictate a thought...  (Ctrl+Enter to save)"; ta.rows = 6;
  const row = el("div", "rc-row", null, box);
  const mic = el("button", "hm-btn", "Dictate", row), sp = el("span", "sp", null, row), cancel = el("button", "hm-btn", "Cancel", row), save = el("button", "hm-btn hm-accent", "Save", row);
  const close = () => { try { rec && rec.stop(); } catch { /* ignore */ } ov.remove(); };
  let rec = null;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  mic.onclick = () => {
    if (!SR) { ctx.toast("Dictation is not available in this build of Electron. Type instead."); return; }
    if (rec) { rec.stop(); rec = null; mic.textContent = "Dictate"; return; }
    rec = new SR(); rec.continuous = true; rec.interimResults = false;
    rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) ta.value += (ta.value && !/\s$/.test(ta.value) ? " " : "") + e.results[i][0].transcript; };
    rec.onerror = () => { rec = null; mic.textContent = "Dictate"; ctx.toast("Dictation failed (no microphone access?)"); };
    rec.onend = () => { rec = null; mic.textContent = "Dictate"; };
    try { rec.start(); mic.textContent = "Stop"; } catch { /* ignore */ }
  };
  const doSave = async () => { const t = ta.value.trim(); if (!t) return close(); await ctx.capture(t); close(); };
  save.onclick = doSave; cancel.onclick = close; ov.addEventListener("mousedown", (e) => { if (e.target === ov) close(); });
  ta.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) doSave(); });
  setTimeout(() => ta.focus(), 30);
  void sp;
}

// ================= HUB: tab strip + panes (Calendar, Today, Search, AI, Custom) =================
export const HUB_TABS = [
  ["brain", "Graph", "M12 8a4 4 0 100 8 4 4 0 000-8 M3 12c3-6 15-6 18 0 M3 12c3 6 15 6 18 0"], ["home", "Home", "M4 11l8-7 8 7 M6 10v10h12V10"],
  ["notes", "Notes", "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7"],
  ["universe", "Universe", "M6 7h.01 M17 5h.01 M12 12h.01 M19 15h.01 M7 18h.01 M14 19h.01"], ["calendar", "Calendar", "M5 6h14v14H5z M5 10h14 M9 3v4 M15 3v4"],
  ["today", "Today", "M12 4v2 M12 18v2 M4 12h2 M18 12h2 M7 7l1.5 1.5 M15.5 15.5L17 17 M17 7l-1.5 1.5 M8.5 15.5L7 17 M12 9a3 3 0 100 6 3 3 0 000-6"],
  ["find", "Search", "M11 5a6 6 0 100 12 6 6 0 000-12 M20 20l-4.5-4.5"], ["ai", "AI", "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"],
  ["chat", "Ask", "M4 5h16v11H9l-5 4z"], ["dash", "Stats", "M4 20V10 M10 20V4 M16 20v-7 M22 20H2"], ["custom", "Custom", "M4 7h10 M18 7h2 M4 17h2 M10 17h10 M14 5v4 M8 15v4"],
];
export function renderHubBar(bar, active, go, extra) {
  bar.replaceChildren();
  const head = el("div", "hs-head", null, bar); const lg = el("img", "hs-logo", null, head); lg.src = "../../build/logo.png"; lg.alt = ""; const ht = el("div", "hs-ht", null, head); el("b", null, extra.vault || "Vault", ht); el("small", null, `${extra.count.toLocaleString()} notes`, ht);
  const nav = el("div", "hs-nav", null, bar);
  HUB_TABS.forEach(([id, label, d]) => {
    const b = el("button", "hs-item" + (id === active ? " on" : ""), null, nav);
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${label}</span>`;
    b.onclick = () => go(id);
  });
  if (extra.folders && extra.folders.length) {
    el("div", "hs-label", "Folders", bar);
    const fl = el("div", "hs-folders", null, bar);
    extra.folders.slice(0, 40).forEach((c) => { const b = el("button", "hs-folder", null, fl); b.style.setProperty("--c", catColor(c.name)); el("i", null, null, b); el("span", null, c.name, b); el("em", null, c.count.toLocaleString(), b); b.onclick = () => extra.openFolder(c.name); });
  }
  const foot = el("div", "hs-foot", null, bar);
  const nn = el("button", "hs-item", null, foot); nn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14 M5 12h14"/></svg><span>New note</span>'; nn.onclick = () => extra.newNote();
  const st = el("button", "hs-item", null, foot); st.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M18.4 5.6l-2.1 2.1 M7.7 16.3l-2.1 2.1"/></svg><span>Settings</span>'; st.onclick = () => go("settings");
}
const HIDE_KEY = "sb-home-hide";
export function widgetsHidden() { try { return new Set(JSON.parse(localStorage.getItem(HIDE_KEY)) || []); } catch { return new Set(); } }
function setHidden(set) { try { localStorage.setItem(HIDE_KEY, JSON.stringify([...set])); } catch { /* ignore */ } }

export function renderPane(name, root, ctx) {
  root.replaceChildren(); root.className = "hm-root";
  const page = el("div", "hm-page", null, root);
  const title = (t) => { const h = el("div", "hm-head", null, page); const hl = el("div", "hm-hl", null, h); el("div", "hm-greet", t, hl); return h; };
  const disposers = [];
  const dayRow = (host, r) => { const a = el("button", "hm-row", null, host); el("span", null, r.title, a); el("small", null, ago(r.mtime), a); a.onclick = () => ctx.open(r.path); };
  const split = () => { const wrap = el("div", "pn-split", null, page); return [el("div", "hm-card", null, wrap), el("div", "hm-card", null, wrap)]; };
  if (name === "calendar") {
    title("Calendar", "Every day you edited notes lights up. Click a day to see what changed.");
    const [left, right] = split();
    const byDay = new Map(); for (const r of ctx.recs) { const k = ymd(new Date(r.mtime)); (byDay.get(k) || byDay.set(k, []).get(k)).push(r); }
    const view = new Date(); view.setDate(1); let sel = ymd(new Date());
    const draw = () => {
      left.replaceChildren(); right.replaceChildren();
      const nav = el("div", "hm-calnav", null, left), pv = el("button", "hm-ib", "<", nav); el("b", null, view.toLocaleDateString([], { month: "long", year: "numeric" }), nav); const nx = el("button", "hm-ib", ">", nav);
      pv.onclick = () => { view.setMonth(view.getMonth() - 1); draw(); }; nx.onclick = () => { view.setMonth(view.getMonth() + 1); draw(); };
      const g = el("div", "hm-calgrid pn-big", null, left); ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d) => el("i", "hm-dow", d, g));
      const first = (view.getDay() + 6) % 7, days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
      for (let i = 0; i < first; i++) el("span", "hm-day off", "", g);
      for (let d = 1; d <= days; d++) {
        const key = ymd(new Date(view.getFullYear(), view.getMonth(), d)), n = (byDay.get(key) || []).length;
        const b = el("button", "hm-day" + (key === ymd(new Date()) ? " now" : "") + (n ? " has" : "") + (key === sel ? " sel" : ""), null, g);
        el("span", null, String(d), b); if (n) { el("small", null, String(n), b); b.style.setProperty("--lvl", Math.min(1, 0.25 + n / 12)); }
        b.onclick = () => { sel = key; draw(); };
      }
      const list = byDay.get(sel) || []; el("div", "hm-title", `${sel}  /  ${list.length} edited`, right);
      const [yy, mm, dd] = sel.split("-").map(Number), dt = new Date(yy, mm - 1, dd);
      const dn = el("button", "hm-btn hm-accent", ctx.exists(ctx.dailyPath(dt)) ? "Open that day's note" : "Create that day's note", right); dn.onclick = () => ctx.openDaily(dt);
      const box = el("div", "hm-daylist", null, right); list.slice(0, 30).forEach((r) => dayRow(box, r));
    };
    draw();
  } else if (name === "today") {
    title("Today");
    const [left, right] = split();
    el("div", "hm-title", "Today's note", left);
    const body = el("pre", "pn-note", "Loading...", left);
    ctx.readDaily().then((t) => { body.textContent = t.trim() || "Nothing written yet today."; });
    const row = el("div", "rc-row", null, left); const o = el("button", "hm-btn hm-accent", "Open in editor", row); o.onclick = () => ctx.openDaily(new Date()); const cp = el("button", "hm-btn", "Quick capture", row); cp.onclick = () => ctx.record();
    el("div", "hm-title", "Touched today", right); const s0 = new Date(); s0.setHours(0, 0, 0, 0);
    const list = ctx.recs.filter((r) => r.mtime >= s0.getTime()).sort((a, b) => b.mtime - a.mtime);
    if (!list.length) el("div", "hm-dim", "No notes edited yet today.", right);
    list.slice(0, 20).forEach((r) => dayRow(right, r));
  } else if (name === "find") {
    title("Search", `${ctx.recs.length.toLocaleString()} notes, ranked results with a snippet`);
    const c = el("div", "hm-card", null, page), inp = el("input", "pn-search", null, c); inp.placeholder = "Search every note..."; inp.spellcheck = false;
    const out = el("div", "pn-results", null, c); let t = 0, tok = 0;
    inp.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const q = inp.value.trim(), my = ++tok; if (!q) { out.replaceChildren(); return; }
        const r = await ctx.search(q); if (my !== tok) return; out.replaceChildren();
        if (!r.length) el("div", "hm-dim", "No results", out);
        r.slice(0, 40).forEach((h) => { const a = el("button", "pn-res", null, out); a.style.setProperty("--c", catColor(catOf(h.path))); const b = el("b", null, null, a); el("i", "hm-dot", null, b); b.append(h.title); el("small", null, h.path, a); if (h.snip) el("em", null, h.snip, a); a.onclick = () => ctx.open(h.path); });
      }, 140);
    };
    setTimeout(() => inp.focus(), 40);
  } else if (name === "ai") {
    title("AI", "Everything your connected AI reads, searches and writes in this vault, live.");
    const [left, right] = split();
    el("div", "hm-title", "Live feed", left); const feed = el("div", "hm-feed", null, left);
    const VERB = { read: "is reading", search: "searched", write: "wrote" };
    const draw = () => {
      feed.replaceChildren(); const list = ctx.activity();
      if (!list.length) { el("div", "hm-dim", "Nothing yet. Connect an AI in Ask, then ask it something about your vault.", feed); return; }
      list.slice(0, 30).forEach((ev) => { const r = el("div", "hm-ev hm-ev-" + ev.kind, null, feed); el("i", null, null, r); const t = el("span", null, null, r); el("b", null, ev.who, t); t.append(` ${VERB[ev.kind] || ev.kind}${ev.q ? ` "${ev.q.slice(0, 40)}"` : ""} `); if (ev.paths[0]) { const a = el("a", null, ev.paths[0].split("/").pop().replace(NOTE_RE, "") + (ev.paths.length > 1 ? ` +${ev.paths.length - 1}` : ""), t); a.onclick = () => ctx.open(ev.paths[0]); } el("small", null, ago(ev.t), r); });
    };
    draw(); disposers.push(ctx.onActivity(draw));
    el("div", "hm-title", "Connection", right); el("div", "hm-dim", "Your AI talks to SecondBrain over MCP and the local API. It only gets the passages it asks for, which saves tokens.", right);
    const a = el("button", "hm-btn hm-accent", "Open Ask AI", right); a.onclick = () => ctx.go("chat");
  } else if (name === "custom") {
    title("Customize");
    const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
    const tabs = el("div", "cz-tabs", null, page), body = el("div", "cz-body", null, page);
    const TABS = ["View", "Notes", "AI", "General"]; let cur = store("sb-cz-tab", "View");
    const draw = () => {
      tabs.replaceChildren(); body.replaceChildren();
      TABS.forEach((t) => { const b = el("button", "cz-tab" + (t === cur ? " on" : ""), t, tabs); b.onclick = () => { cur = t; try { localStorage.setItem("sb-cz-tab", JSON.stringify(t)); } catch { /* ignore */ } draw(); }; });
      if (cur === "View") drawView(); else if (cur === "Notes") drawNotes(); else if (cur === "AI") drawAi(); else drawGeneral();
    };
    const sectionTitle = (t, host) => el("div", "cz-h", t, host || body);
    const drawView = () => {
      const api = ctx.brainApi();
      if (!api) { el("div", "hm-dim", "Open the Graph tab once so the shapes can load, then come back here.", body); return; }
      sectionTitle("Shape");
      const grid = el("div", "cz-shapes", null, body);
      const cards = {};
      const palette = () => api.palettes[api.opts.palette] || api.palettes.aurora;
      api.layouts.forEach((l) => {
        const c = el("button", "cz-shape" + (api.opts.layout === l.id ? " on" : ""), null, grid);
        const cv = el("canvas", null, null, c); cv.width = 320; cv.height = 190;
        el("span", null, l.label, c); cards[l.id] = { c, cv };
        c.onclick = () => { api.setForm(l.id); for (const k in cards) cards[k].c.classList.toggle("on", k === l.id); ctx.toast(l.label); };
      });
      const paint = () => { for (const l of api.layouts) drawShape(cards[l.id].cv, l.id, palette()); };
      paint();

      sectionTitle("Colours");
      const th = el("div", "cz-themes", null, body);
      const sw = {};
      api.order.forEach((id) => {
        const p = api.palettes[id], b = el("button", "cz-theme" + (api.opts.palette === id ? " on" : ""), null, th);
        el("i", null, null, b).style.background = `linear-gradient(135deg, ${p[0]}, ${p[1 % p.length]} 55%, ${p[2 % p.length]})`;
        el("span", null, id[0].toUpperCase() + id.slice(1), b); sw[id] = b;
        b.onclick = () => { api.setTheme(id); for (const k in sw) sw[k].classList.toggle("on", k === id); paint(); };
      });
      sectionTitle("Colour notes by");
      const cb = el("div", "cz-pills", null, body);
      [["folder", "Folder"], ["age", "Age"], ["links", "Links"]].forEach(([v, t]) => { const b = el("button", "cz-pill" + (api.opts.colorBy === v ? " on" : ""), t, cb); b.onclick = () => { api.colorBy(v); [...cb.children].forEach((x) => x.classList.toggle("on", x === b)); }; });

      sectionTitle("Grid");
      const gs = el("div", "cz-grids", null, body);
      [["none", "None"], ["grid", "Grid"], ["polar", "Polar"], ["dots", "Dots"]].forEach(([v, t]) => {
        const b = el("button", "cz-grid" + (api.opts.grid === v ? " on" : ""), null, gs);
        const cv = el("canvas", null, null, b); cv.width = 160; cv.height = 90; const g = cv.getContext("2d"); g.strokeStyle = "rgba(255,255,255,.45)"; g.fillStyle = "rgba(255,255,255,.6)"; g.lineWidth = 1;
        if (v === "grid") { for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(20 + i * 15, 60 - i * 0.2); g.lineTo(60 + i * 10, 15); g.stroke(); } for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(20 - k * 4, 60 - k * 11); g.lineTo(140 + k * 4, 60 - k * 11); g.stroke(); } }
        if (v === "polar") { for (let k = 1; k <= 4; k++) { g.beginPath(); g.ellipse(80, 48, k * 22, k * 9, 0, 0, 6.283); g.stroke(); } for (let a = 0; a < 6.283; a += 0.52) { g.beginPath(); g.moveTo(80, 48); g.lineTo(80 + Math.cos(a) * 88, 48 + Math.sin(a) * 36); g.stroke(); } }
        if (v === "dots") { for (let x = 0; x < 9; x++) for (let z = 0; z < 5; z++) { g.beginPath(); g.arc(24 + x * 14 + z * 3, 18 + z * 14, 1.6, 0, 6.283); g.fill(); } }
        el("span", null, t, b); b.onclick = () => { api.setGrid(v); [...gs.children].forEach((x) => x.classList.toggle("on", x === b)); };
      });

      sectionTitle("Motion and size");
      const row = (label, min, max, val, on) => { const r = el("label", "cz-slider", null, body); el("span", null, label, r); const i = el("input", null, null, r); i.type = "range"; i.min = min; i.max = max; i.value = val; const v = el("em", null, `${val}%`, r); i.oninput = () => { v.textContent = i.value + "%"; on(+i.value / 100); }; };
      row("Shape", 0, 100, Math.round(api.opts.amount * 100), (v) => api.setAmount(v));
      row("Spread", 0, 100, Math.round(((api.opts.spread - 1) / 0.9) * 100), (v) => { api.opts.spread = 1 + v * 0.9; api.apply(); });
      row("Point size", 40, 220, Math.round(api.opts.size * 100), (v) => { api.opts.size = v; api.apply(); });
      row("Glow", 0, 200, Math.round(api.opts.glow * 100), (v) => { api.opts.glow = v; api.apply(); });
      row("Speed", 10, 300, Math.round(api.opts.speed * 100), (v) => { api.opts.speed = v; api.apply(); });
      const tg = (label, key) => { const l = el("label", "pn-toggle", null, body); const cb2 = el("input", null, null, l); cb2.type = "checkbox"; cb2.checked = !!api.opts[key]; el("span", null, label, l); cb2.onchange = () => { api.opts[key] = cb2.checked; api.apply(); }; };
      tg("Slowly turn", "rotate");
      sectionTitle("Show");
      tg("Body", "body"); tg("Notes", "notes"); tg("Labels", "labels"); tg("Pulses when an AI reads", "pulses");
      const ll = el("label", "pn-toggle", null, body), lc = el("input", null, null, ll); lc.type = "checkbox"; lc.checked = api.opts.links > 0.7; el("span", null, "All links", ll); lc.onchange = () => { api.opts.links = lc.checked ? 1 : 0.35; api.apply(); };
    };
    const drawNotes = () => {
      sectionTitle("Home widgets");
      const hid = widgetsHidden();
      ["Today", "AI activity", "Calendar", "Weather", "Recent notes"].forEach((w) => { const l = el("label", "pn-toggle", null, body); const cb = el("input", null, null, l); cb.type = "checkbox"; cb.checked = !hid.has(w); el("span", null, w, l); cb.onchange = () => { if (cb.checked) hid.delete(w); else hid.add(w); setHidden(hid); }; });
      el("div", "hm-dim", "Changes apply the next time you open Home.", body);
      sectionTitle("Weather city");
      const f = el("form", "hm-city", null, body), i = el("input", null, null, f); i.value = ctx.getCity(); i.placeholder = "City"; el("button", "hm-btn", "Save", f); f.onsubmit = (e) => { e.preventDefault(); ctx.setCity(i.value.trim()); ctx.toast("Weather city saved"); };
    };
    const drawAi = () => {
      sectionTitle("Your AI");
      el("div", "hm-dim", "Pick which AI answers in Ask and see what it reads. It only gets the passages it asks for.", body);
      const a = el("button", "hm-btn hm-accent", "Open connections", body); a.onclick = () => ctx.go("chat");
      const b = el("button", "hm-btn", "See live activity", body); b.onclick = () => ctx.go("ai");
    };
    const drawGeneral = () => {
      sectionTitle("App");
      el("div", "hm-dim", "Accent colour, fonts, layout, shortcuts, plugins and updates live in Settings.", body);
      const a = el("button", "hm-btn hm-accent", "Open Settings", body); a.onclick = () => ctx.go("settings");
    };
    draw();
  }
  return { dispose() { disposers.forEach((f) => { try { f(); } catch { /* ignore */ } }); } };
}

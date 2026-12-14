// Home (widgets) and Universe (particle galaxy). Plain DOM + canvas, loaded on first use.
const el = (tag, cls, text, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.append(e); return e; };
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
  root.replaceChildren(); root.className = "hm-root";
  const disposers = [];
  const recs = ctx.recs, cats = categories(recs);
  const page = el("div", "hm-page", null, root);

  // header: greeting, clock, actions
  const head = el("div", "hm-head", null, page);
  const hl = el("div", "hm-hl", null, head);
  const greet = el("div", "hm-greet", null, hl), clock = el("div", "hm-clock", null, hl), sub = el("div", "hm-sub", `${ctx.vaultName}  /  ${recs.length.toLocaleString()} notes  /  ${cats.length} categories`, hl);
  const tick = () => { const d = new Date(), h = d.getHours(); greet.textContent = h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; clock.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + "  " + d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }); };
  tick(); const ct = setInterval(tick, 15000); disposers.push(() => clearInterval(ct));
  const act = el("div", "hm-actions", null, head);
  const rec = el("button", "hm-btn hm-rec", "Record", act); rec.title = "Quick capture (Ctrl+Alt+R)"; rec.onclick = () => ctx.record();
  const ask = el("button", "hm-btn", "Ask AI", act); ask.onclick = () => ctx.go("chat");
  const uni = el("button", "hm-btn", "Universe", act); uni.onclick = () => ctx.go("universe");

  const grid = el("div", "hm-grid", null, page);
  const hide = widgetsHidden();
  const card = (title, cls = "") => { const c = el("section", "hm-card " + cls, null, grid); if (hide.has(title)) c.style.display = "none"; el("div", "hm-title", title, c); return el("div", "hm-body", null, c); };

  // today
  const today = card("Today", "hm-today");
  const todayPath = ctx.dailyPath(new Date());
  const have = ctx.exists(todayPath);
  el("div", "hm-big", new Date().toLocaleDateString([], { weekday: "long" }), today);
  el("div", "hm-dim", new Date().toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" }), today);
  const tb = el("button", "hm-btn hm-accent", have ? "Open today's note" : "Start today's note", today); tb.onclick = () => ctx.openDaily(new Date());
  const startOf = new Date(); startOf.setHours(0, 0, 0, 0);
  const editedToday = recs.filter((r) => r.mtime >= startOf.getTime());
  el("div", "hm-dim", `${editedToday.length} note${editedToday.length === 1 ? "" : "s"} touched today`, today);

  // weather
  const wx = card("Weather", "hm-wx");
  const drawWx = async () => {
    wx.replaceChildren(); const city = ctx.getCity();
    if (!city) { const f = el("form", "hm-city", null, wx); const i = el("input", null, null, f); i.placeholder = "Your city"; el("button", "hm-btn", "Show weather", f); f.onsubmit = (e) => { e.preventDefault(); if (i.value.trim()) { ctx.setCity(i.value.trim()); drawWx(); } }; el("div", "hm-dim", "Only the city name is sent to Open-Meteo.", wx); return; }
    el("div", "hm-dim", "Loading...", wx);
    try {
      const w = await loadWeather(city); wx.replaceChildren();
      el("div", "hm-temp", `${w.t}${w.unit}`, wx); el("div", "hm-big", WX[w.code] || "Weather", wx);
      el("div", "hm-dim", `${w.place}   H ${w.hi}  L ${w.lo}   wind ${w.wind} km/h`, wx);
      const ch = el("button", "hm-link", "change city", wx); ch.onclick = () => { ctx.setCity(""); drawWx(); };
    } catch (e) { wx.replaceChildren(); el("div", "hm-dim", "Could not load weather (" + (e.message || e) + ")", wx); const ch = el("button", "hm-link", "change city", wx); ch.onclick = () => { ctx.setCity(""); drawWx(); }; }
  };
  drawWx();

  // calendar
  const cal = card("Calendar", "hm-cal");
  let view = new Date(); view.setDate(1);
  const byDay = new Map();
  for (const r of recs) { const k = ymd(new Date(r.mtime)); (byDay.get(k) || byDay.set(k, []).get(k)).push(r); }
  const dayList = el("div", "hm-daylist", null, cal.parentElement);
  const drawCal = () => {
    cal.replaceChildren();
    const nav = el("div", "hm-calnav", null, cal);
    const pv = el("button", "hm-ib", "<", nav), lab = el("b", null, view.toLocaleDateString([], { month: "long", year: "numeric" }), nav), nx = el("button", "hm-ib", ">", nav);
    pv.onclick = () => { view.setMonth(view.getMonth() - 1); drawCal(); }; nx.onclick = () => { view.setMonth(view.getMonth() + 1); drawCal(); };
    const g = el("div", "hm-calgrid", null, cal);
    ["M", "T", "W", "T", "F", "S", "S"].forEach((d) => el("i", "hm-dow", d, g));
    const first = (view.getDay() + 6) % 7, days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate(), now = ymd(new Date());
    for (let i = 0; i < first; i++) el("span", "hm-day off", "", g);
    for (let d = 1; d <= days; d++) {
      const key = ymd(new Date(view.getFullYear(), view.getMonth(), d)), n = (byDay.get(key) || []).length;
      const b = el("button", "hm-day" + (key === now ? " now" : "") + (n ? " has" : ""), String(d), g);
      if (n) b.style.setProperty("--lvl", Math.min(1, 0.25 + n / 12));
      b.title = n ? `${n} note${n > 1 ? "s" : ""} edited` : "";
      b.onclick = () => {
        dayList.replaceChildren(); const list = byDay.get(key) || [];
        el("div", "hm-sub", `${key}: ${list.length} note${list.length === 1 ? "" : "s"} edited`, dayList);
        list.slice(0, 8).forEach((r) => { const a = el("button", "hm-row", r.title, dayList); a.onclick = () => ctx.open(r.path); });
        const dn = el("button", "hm-row hm-accent2", ctx.exists(ctx.dailyPath(new Date(view.getFullYear(), view.getMonth(), d))) ? "Open that day's note" : "Create that day's note", dayList); dn.onclick = () => ctx.openDaily(new Date(view.getFullYear(), view.getMonth(), d));
      };
    }
  };
  drawCal();

  // categories
  const cc = card("Categories", "hm-wide");
  const cg = el("div", "hm-cats", null, cc);
  const maxC = cats[0] ? cats[0].count : 1;
  cats.slice(0, 24).forEach((c) => {
    const b = el("button", "hm-cat", null, cg); b.style.setProperty("--c", catColor(c.name));
    el("i", "hm-dot", null, b); const t = el("span", "hm-cat-t", null, b); el("b", null, c.name, t); el("small", null, `last ${ago(c.last)}`, t);
    el("em", null, c.count.toLocaleString(), b); const bar = el("u", "hm-bar", null, b); bar.style.width = Math.max(4, (c.count / maxC) * 100) + "%";
    b.onclick = () => ctx.openFolder(c.name);
  });

  // AI activity
  const af = card("AI activity", "hm-ai");
  const feed = el("div", "hm-feed", null, af);
  const VERB = { read: "is reading", search: "searched", write: "wrote" };
  const drawFeed = () => {
    feed.replaceChildren(); const list = ctx.activity();
    if (!list.length) { el("div", "hm-dim", "Nothing yet. When your AI searches or reads the vault, it shows up here live.", feed); return; }
    list.slice(0, 8).forEach((ev) => { const r = el("div", "hm-ev hm-ev-" + ev.kind, null, feed); el("i", null, null, r); const t = el("span", null, null, r); el("b", null, ev.who, t); t.append(` ${VERB[ev.kind] || ev.kind}${ev.q ? ` "${ev.q.slice(0, 36)}"` : ""} `); if (ev.paths[0]) { const a = el("a", null, ev.paths[0].split("/").pop().replace(NOTE_RE, "") + (ev.paths.length > 1 ? ` +${ev.paths.length - 1}` : ""), t); a.onclick = () => ctx.open(ev.paths[0]); } el("small", null, ago(ev.t), r); });
  };
  drawFeed(); disposers.push(ctx.onActivity(drawFeed));
  const ft = setInterval(drawFeed, 20000); disposers.push(() => clearInterval(ft));

  // recent
  const rc = card("Recent notes", "hm-recent");
  [...recs].sort((a, b) => b.mtime - a.mtime).slice(0, 9).forEach((r) => { const a = el("button", "hm-row", null, rc); a.style.setProperty("--c", catColor(catOf(r.path))); el("i", "hm-dot", null, a); el("span", null, r.title, a); el("small", null, ago(r.mtime), a); a.onclick = () => ctx.open(r.path); });

  // vault pulse
  const pl = card("Vault pulse", "hm-pulse");
  const words = recs.reduce((a, r) => a + (r.words || 0), 0), links = recs.reduce((a, r) => a + (r.links || 0), 0);
  [["notes", recs.length], ["words", words], ["links", links], ["categories", cats.length]].forEach(([l, n]) => { const t = el("div", "hm-stat", null, pl); el("b", null, n.toLocaleString(), t); el("small", null, l, t); });

  return { dispose() { disposers.forEach((f) => { try { f(); } catch { /* ignore */ } }); } };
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
  ["universe", "Universe", "M6 7h.01 M17 5h.01 M12 12h.01 M19 15h.01 M7 18h.01 M14 19h.01"], ["calendar", "Calendar", "M5 6h14v14H5z M5 10h14 M9 3v4 M15 3v4"],
  ["today", "Today", "M12 4v2 M12 18v2 M4 12h2 M18 12h2 M7 7l1.5 1.5 M15.5 15.5L17 17 M17 7l-1.5 1.5 M8.5 15.5L7 17 M12 9a3 3 0 100 6 3 3 0 000-6"],
  ["find", "Search", "M11 5a6 6 0 100 12 6 6 0 000-12 M20 20l-4.5-4.5"], ["ai", "AI", "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"],
  ["chat", "Ask", "M4 5h16v11H9l-5 4z"], ["dash", "Stats", "M4 20V10 M10 20V4 M16 20v-7 M22 20H2"], ["custom", "Custom", "M4 7h10 M18 7h2 M4 17h2 M10 17h10 M14 5v4 M8 15v4"],
];
export function renderHubBar(bar, active, go) {
  bar.replaceChildren();
  const inner = el("div", "hb-in", null, bar);
  HUB_TABS.forEach(([id, label, d]) => {
    const b = el("button", "hb-tab" + (id === active ? " on" : ""), null, inner);
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${label}</span>`;
    b.onclick = () => go(id);
  });
}
const HIDE_KEY = "sb-home-hide";
export function widgetsHidden() { try { return new Set(JSON.parse(localStorage.getItem(HIDE_KEY)) || []); } catch { return new Set(); } }
function setHidden(set) { try { localStorage.setItem(HIDE_KEY, JSON.stringify([...set])); } catch { /* ignore */ } }

export function renderPane(name, root, ctx) {
  root.replaceChildren(); root.className = "hm-root";
  const page = el("div", "hm-page", null, root);
  const title = (t, s) => { const h = el("div", "hm-head", null, page); const hl = el("div", "hm-hl", null, h); el("div", "hm-greet", t, hl); if (s) el("div", "hm-clock", s, hl); return h; };
  const disposers = [];
  const dayRow = (host, r) => { const a = el("button", "hm-row", null, host); a.style.setProperty("--c", catColor(catOf(r.path))); el("i", "hm-dot", null, a); el("span", null, r.title, a); el("small", null, ago(r.mtime), a); a.onclick = () => ctx.open(r.path); };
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
    title("Today", new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }));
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
    title("Customize", "Pick what Home shows, where your weather comes from, and where the app opens.");
    const [left, right] = split();
    el("div", "hm-title", "Home widgets", left); const hid = widgetsHidden();
    ["Today", "Weather", "Calendar", "Categories", "AI activity", "Recent notes", "Vault pulse"].forEach((w) => { const l = el("label", "pn-toggle", null, left); const cb = el("input", null, null, l); cb.type = "checkbox"; cb.checked = !hid.has(w); el("span", null, w, l); cb.onchange = () => { if (cb.checked) hid.delete(w); else hid.add(w); setHidden(hid); }; });
    el("div", "hm-dim", "Changes apply the next time you open Home.", left);
    el("div", "hm-title", "Weather city", right); const f = el("form", "hm-city", null, right), i = el("input", null, null, f); i.value = ctx.getCity(); i.placeholder = "City"; el("button", "hm-btn", "Save", f); f.onsubmit = (e) => { e.preventDefault(); ctx.setCity(i.value.trim()); ctx.toast("Weather city saved"); };
    const s = el("div", "hm-title", "More", right); s.style.marginTop = "18px"; const st = el("button", "hm-btn", "Colours, fonts and layout...", right); st.onclick = () => ctx.go("settings");
  }
  return { dispose() { disposers.forEach((f) => { try { f(); } catch { /* ignore */ } }); } };
}

// Dashboard charts as plain DOM and SVG.
import { GraphData, OTHER_COLOR, PALETTE } from "./graphdata";

const NS = "http://www.w3.org/2000/svg";

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string, parent?: Element): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

export function sv(tag: string, attrs: Record<string, string | number> = {}, parent?: Element, text?: string): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
  if (text !== undefined) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

export function accentHex(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : "#e9a04b";
}
/** Mix two #rrggbb colours: k=0 gives a, k=1 gives b. */
export function mix(a: string, b: string, k: number): string {
  const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(p(a, i) * (1 - k) + p(b, i) * k).toString(16).padStart(2, "0")).join("");
}
function title(el: SVGElement, text: string) { sv("title", {}, el, text); }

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


const pad2 = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function countUp(el: HTMLElement, to: number, ms = 900) {
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(to * e).toLocaleString();
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ------------------------------------------------------------------ activity heatmap

export function heatmap(parent: HTMLElement, mtimes: number[]) {
  const counts = new Map<string, number>();
  for (const m of mtimes) { const k = dayKey(new Date(m)); counts.set(k, (counts.get(k) || 0) + 1); }
  const WEEKS = 53, CELL = 11, GAP = 3, LEFT = 26, TOP = 18;
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - (WEEKS - 1) * 7 - end.getDay());
  const vals = [...counts.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const q = (p: number) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] : 1;
  const t1 = q(0.35), t2 = q(0.65), t3 = q(0.88);
  const acc = accentHex();
  const LEVEL = ["#161a21", mix(acc, "#161a21", 0.4), mix(acc, "#161a21", 0.7), acc, mix(acc, "#ffffff", 0.45)];
  const W = LEFT + WEEKS * (CELL + GAP), H = TOP + 7 * (CELL + GAP);
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-heat", preserveAspectRatio: "xMinYMid meet" }, parent);
  const tip = makeTip(parent);
  ["Mon", "Wed", "Fri"].forEach((d, i) => sv("text", { x: 0, y: TOP + (i * 2 + 1) * (CELL + GAP) + CELL - 2, class: "mb-axis" }, svg, d));
  let lastMonth = -1;
  let total = 0, activeDays = 0;
  for (let w = 0; w < WEEKS; w++) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(start); date.setDate(start.getDate() + w * 7 + d);
      if (date > end) continue;
      if (d === 0 && date.getMonth() !== lastMonth) {
        lastMonth = date.getMonth();
        sv("text", { x: LEFT + w * (CELL + GAP), y: 10, class: "mb-axis" }, svg, MONTHS[lastMonth]);
      }
      const c = counts.get(dayKey(date)) || 0;
      total += c; if (c) activeDays++;
      const lvl = c === 0 ? 0 : c <= t1 ? 1 : c <= t2 ? 2 : c <= t3 ? 3 : 4;
      const r = sv("rect", {
        x: LEFT + w * (CELL + GAP), y: TOP + d * (CELL + GAP), width: CELL, height: CELL, rx: 3,
        fill: LEVEL[lvl], class: "mb-heat-cell", style: `animation-delay:${(w * 9 + d * 3).toFixed(0)}ms`,
      }, svg);
      const label = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
      r.addEventListener("pointermove", (e: Event) => { const pe = e as PointerEvent; tip.show(`<b>${label}</b><span>${c} note${c === 1 ? "" : "s"} edited</span>`, pe.clientX, pe.clientY); });
      r.addEventListener("pointerleave", () => tip.hide());
    }
  }
  const legend = h("div", "mb-legend", undefined, parent);
  h("span", "mb-legend-text", `${total.toLocaleString()} edits over ${activeDays} active days`, legend);
  const sw = h("span", "mb-legend-scale", undefined, legend);
  h("span", "mb-legend-text", "less", sw);
  LEVEL.forEach((c) => { const b = h("i", "mb-legend-box", undefined, sw); b.style.background = c; });
  h("span", "mb-legend-text", "more", sw);
}

// ------------------------------------------------------------------ folder sunburst

export function sunburst(parent: HTMLElement, paths: string[], onPick?: (folder: string) => void) {
  const top = new Map<string, Map<string, number>>();
  for (const p of paths) {
    const s = p.split("/");
    const k = s.length > 1 ? s[0] : "(vault root)";
    const sub = s.length > 2 ? s[1] : "";
    if (!top.has(k)) top.set(k, new Map());
    const m = top.get(k)!;
    m.set(sub, (m.get(sub) || 0) + 1);
  }
  const ranked = [...top.entries()].map(([name, m]) => ({ name, m, total: [...m.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
  const shown = ranked.slice(0, 9);
  const rest = ranked.slice(9).reduce((a, b) => a + b.total, 0);
  const total = paths.length || 1;

  const S = 250, C = S / 2;
  const svg = sv("svg", { viewBox: `0 0 ${S} ${S}`, class: "mb-svg mb-sun" }, parent);
  const pol = (r: number, a: number) => [C + r * Math.sin(a), C - r * Math.cos(a)];
  const arc = (r0: number, r1: number, a0: number, a1: number) => {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const [x0, y0] = pol(r1, a0), [x1, y1] = pol(r1, a1), [x2, y2] = pol(r0, a1), [x3, y3] = pol(r0, a0);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r1} ${r1} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${r0} ${r0} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;
  };
  let a = 0;
  const GAPA = 0.012;
  const legendRows: { name: string; count: number; color: string }[] = [];
  shown.forEach((g, i) => {
    const color = PALETTE[i % PALETTE.length];
    const span = (g.total / total) * Math.PI * 2;
    const a0 = a, a1 = a + span;
    legendRows.push({ name: g.name, count: g.total, color });
    if (span > 0.004) {
      const p = sv("path", { d: arc(44, 76, a0 + GAPA, a1 - GAPA), fill: color, class: "mb-sun-arc", opacity: 0.92, style: `animation-delay:${i * 70}ms` }, svg);
      title(p, `${g.name}: ${g.total.toLocaleString()} notes`);
      p.addEventListener("click", () => onPick?.(g.name));
      // children
      const subs = [...g.m.entries()].sort((x, y) => y[1] - x[1]);
      const keep = subs.slice(0, 6);
      const other = subs.slice(6).reduce((s2, e) => s2 + e[1], 0);
      if (other) keep.push(["other", other]);
      let b = a0;
      keep.forEach(([sub, c], j) => {
        const sp = (c / total) * Math.PI * 2;
        if (sp > 0.006) {
          const cp = sv("path", { d: arc(80, 108, b + GAPA, b + sp - GAPA), fill: color, class: "mb-sun-arc", opacity: j % 2 ? 0.34 : 0.5, style: `animation-delay:${i * 70 + 160}ms` }, svg);
          title(cp, `${g.name}${sub ? "/" + sub : ""}: ${c.toLocaleString()} notes`);
        }
        b += sp;
      });
    }
    a = a1;
  });
  if (rest) {
    const p = sv("path", { d: arc(44, 76, a + GAPA, Math.PI * 2 - GAPA), fill: OTHER_COLOR, opacity: 0.6, class: "mb-sun-arc" }, svg);
    title(p, `other folders: ${rest.toLocaleString()} notes`);
    legendRows.push({ name: "other folders", count: rest, color: OTHER_COLOR });
  }
  sv("text", { x: C, y: C - 1, class: "mb-sun-n", "text-anchor": "middle" }, svg, paths.length.toLocaleString());
  sv("text", { x: C, y: C + 13, class: "mb-sun-l", "text-anchor": "middle" }, svg, "notes");

  const lg = h("div", "mb-sun-legend", undefined, parent);
  for (const r of legendRows.slice(0, 8)) {
    const row = h("div", "mb-sun-row", undefined, lg);
    const dot = h("i", "mb-dot", undefined, row); dot.style.background = r.color;
    h("span", "mb-sun-name", r.name, row);
    h("span", "mb-sun-count", r.count.toLocaleString(), row);
  }
}

// ------------------------------------------------------------------ top tags

export function tagBars(parent: HTMLElement, tags: Map<string, number>, limit = 10) {
  const rows = [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (!rows.length) { h("div", "mb-empty-note", "No tags in the vault yet.", parent); return; }
  const max = rows[0][1];
  rows.forEach(([tag, c], i) => {
    const row = h("div", "mb-tag", undefined, parent);
    h("span", "mb-tag-rank", String(i + 1).padStart(2, "0"), row);
    h("span", "mb-tag-name", "#" + tag, row);
    const track = h("div", "mb-tag-track", undefined, row);
    const fill = h("div", "mb-tag-fill", undefined, track);
    fill.style.background = `linear-gradient(90deg, ${PALETTE[i % PALETTE.length]}33, ${PALETTE[i % PALETTE.length]})`;
    h("span", "mb-tag-count", c.toLocaleString(), row);
    // grow in, one after another
    window.setTimeout(() => { fill.style.width = `${Math.max(3, Math.round((c / max) * 100))}%`; }, 80 + i * 70);
  });
}

// ------------------------------------------------------------------ growth area chart

let gradId = 0;

export function areaChart(parent: HTMLElement, pts: { t: number; notes: number; links: number }[]) {
  if (pts.length < 2) { h("div", "mb-empty-note", "Not enough history yet.", parent); return; }
  const W = Math.max(260, Math.round(parent.clientWidth || 360)), H = Math.round(W * 0.5), L = 36, R = 10, T = 12, B = 26;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-area" }, parent);
  const defs = sv("defs", {}, svg);
  const tip = makeTip(parent);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const series: { key: "notes" | "links"; color: string; label: string }[] = [
    { key: "notes", color: accentHex(), label: "notes" },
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

// ------------------------------------------------------------------ project timeline

export function timeline(parent: HTMLElement, items: { t: number; title: string }[], days = 42) {
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const counts = new Array(days).fill(0) as number[];
  const names: string[][] = Array.from({ length: days }, () => []);
  for (const it of items) {
    const d = new Date(it.t); d.setHours(0, 0, 0, 0);
    const idx = days - 1 - Math.round((end.getTime() - d.getTime()) / 86400000);
    if (idx >= 0 && idx < days) { counts[idx]++; names[idx].push(it.title); }
  }
  const max = Math.max(1, ...counts);
  const W = Math.max(260, Math.round(parent.clientWidth || 360)), H = Math.round(W * 0.3), B = 22;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-tl" }, parent);
  const defs = sv("defs", {}, svg);
  const lg = sv("linearGradient", { id: "mbtl", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  sv("stop", { offset: "0%", "stop-color": mix(accentHex(), "#ffffff", 0.3) }, lg); sv("stop", { offset: "100%", "stop-color": accentHex(), "stop-opacity": 0.55 }, lg);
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


export function miniGraph(parent: HTMLElement, g: GraphData, center: number, open: (path: string, newTab: boolean) => void) {
  const W = 380, H = 280, cx = W / 2, cy = H / 2;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "mb-svg mb-mini" }, parent);
  const first = [...g.adj[center]].sort((a, b) => g.nodes[b].deg - g.nodes[a].deg).slice(0, 16);
  const placed = new Map<number, [number, number]>();
  placed.set(center, [cx, cy]);
  const edges: [number, number][] = [];
  const nodes: { i: number; x: number; y: number; r: number; lvl: number }[] = [{ i: center, x: cx, y: cy, r: 9, lvl: 0 }];
  first.forEach((i, k) => {
    const ang = (k / Math.max(1, first.length)) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(ang) * 82, y = cy + Math.sin(ang) * 82;
    placed.set(i, [x, y]);
    edges.push([center, i]);
    nodes.push({ i, x, y, r: 4 + Math.min(4, Math.sqrt(g.nodes[i].deg) * 0.6), lvl: 1 });
    let c2 = 0;
    for (const j of g.adj[i]) {
      if (c2 >= 3) break;
      if (placed.has(j)) { if (j !== center && first.includes(j)) edges.push([i, j]); continue; }
      const a2 = ang + (c2 - 1) * 0.2;
      const x2 = cx + Math.cos(a2) * 128, y2 = cy + Math.sin(a2) * 124;
      placed.set(j, [x2, y2]);
      edges.push([i, j]);
      nodes.push({ i: j, x: x2, y: y2, r: 2.6, lvl: 2 });
      c2++;
    }
  });
  edges.forEach(([a, b], k) => {
    const pa = placed.get(a)!, pb = placed.get(b)!;
    sv("line", { x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1], class: "mb-mini-edge", style: `animation-delay:${k * 18}ms` }, svg);
  });
  for (const nd of nodes) {
    const gn = g.nodes[nd.i];
    const color = g.groups[gn.group]?.color || "#fff";
    const grp = sv("g", { class: "mb-mini-node", style: `animation-delay:${nd.lvl * 120}ms` }, svg);
    if (nd.lvl === 0) sv("circle", { cx: nd.x, cy: nd.y, r: nd.r + 7, fill: color, opacity: 0.12 }, grp);
    const c = sv("circle", { cx: nd.x, cy: nd.y, r: nd.r, fill: color, opacity: nd.lvl === 2 ? 0.7 : 1 }, grp);
    title(c, `${gn.title}\n${gn.path}`);
    grp.addEventListener("click", (e) => open(gn.path, (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey));
    if (nd.lvl <= 1) {
      const lab = gn.title.length > 20 ? gn.title.slice(0, 19) + "…" : gn.title;
      const right = nd.x >= cx;
      sv("text", { x: nd.x + (nd.lvl === 0 ? 0 : right ? nd.r + 4 : -nd.r - 4), y: nd.lvl === 0 ? nd.y - nd.r - 10 : nd.y + 3, class: "mb-mini-label", "text-anchor": nd.lvl === 0 ? "middle" : right ? "start" : "end" }, grp, lab);
    }
  }
  h("div", "mb-legend", `${g.adj[center].length} direct link${g.adj[center].length === 1 ? "" : "s"}. Click a point to open it.`, parent).classList.add("mb-legend-text");
}

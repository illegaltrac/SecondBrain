// Builds the whole dashboard. Plain DOM.
import { accentHex, areaChart, countUp, h, heatmap, miniGraph, sunburst, tagBars, timeline } from "./charts";
import { GraphData } from "./graphdata";

export interface DashRec {
  path: string;
  title: string;
  mtime: number;
  words: number;
  links: number;
  tags: string[];
}

export interface DashCtx {
  vaultName: string;
  builtAt: number;
  recs: DashRec[];
  graph: GraphData | null;
  projectName: string;
  boards: { label: string; path: string }[];
  changesFolder: string;
  quickLinks: { label: string; path: string }[];
  exists(path: string): boolean;
  open(path: string, newTab: boolean): void;
  activePath(): string | null;
  actions: { ask(): void; brain(): void; refresh(): void };
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hh = Math.round(m / 60);
  if (hh < 48) return `${hh} h ago`;
  const d = Math.round(hh / 24);
  if (d < 60) return `${d} d ago`;
  return `${Math.round(d / 30)} mo ago`;
}

function dateFromTitle(title: string, fallback: number): number {
  const m = title.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return fallback;
  const t = new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  return Number.isNaN(t) ? fallback : t;
}

export interface DashHandle { updateLocal(): void }

export function renderDashboard(root: HTMLElement, ctx: DashCtx): DashHandle {
  root.replaceChildren();
  root.classList.add("mb-dash", "mb-root");
  const byPath = new Map(ctx.recs.map((r) => [r.path, r]));
  const shell = h("div", "mb-shell", undefined, root);

  // ---------- left rail ----------
  const rail = h("div", "mb-rail", undefined, shell);
  const brand = h("div", "mb-brand", undefined, rail);
  h("div", "mb-brand-name", "SECOND BRAIN", brand);
  h("div", "mb-brand-sub", ctx.vaultName, brand);
  const nav = h("div", "mb-nav", undefined, rail);
  const main = h("div", "mb-main", undefined, shell);

  const sections: { id: string; label: string; el: HTMLElement }[] = [];
  let delay = 0;
  const card = (id: string, label: string, wide = false): HTMLElement => {
    const c = h("section", "mb-card" + (wide ? " mb-wide" : ""), undefined, main);
    c.style.setProperty("--d", `${delay}ms`);
    delay += 70;
    h("div", "mb-card-title", label, c);
    const body = h("div", "mb-card-body", undefined, c);
    sections.push({ id, label, el: c });
    return body;
  };

  const empty = ctx.recs.length === 0;

  // ---------- overview ----------
  const top = h("div", "mb-top", undefined, main);
  const heading = h("div", "mb-heading", undefined, top);
  h("div", "mb-h1", "Overview", heading);
  h("div", "mb-meta", empty ? "No index yet. Press refresh to build it." : `index updated ${ago(ctx.builtAt)}`, heading);
  const btns = h("div", "mb-btns", undefined, top);
  const bBrain = h("button", "mb-btn mb-btn-accent", "Open brain view", btns);
  const bAsk = h("button", "mb-btn", "Ask AI", btns);
  const bRef = h("button", "mb-btn", "Refresh index", btns);
  bBrain.addEventListener("click", () => ctx.actions.brain());
  bAsk.addEventListener("click", () => ctx.actions.ask());
  bRef.addEventListener("click", () => ctx.actions.refresh());

  if (empty) return { updateLocal() { /* nothing yet */ } };

  const folders = new Set<string>();
  let words = 0, links = 0;
  for (const r of ctx.recs) {
    words += r.words; links += r.links;
    const parts = r.path.split("/"); parts.pop();
    let p = "";
    for (const s of parts) { p = p ? p + "/" + s : s; folders.add(p); }
  }
  const tiles = h("div", "mb-tiles mb-wide", undefined, main);
  [[ctx.recs.length, "notes", accentHex()], [folders.size, "folders", "#ff8f6b"], [words, "words", "#3dff9a"], [links, "links", "#6fb8ff"]].forEach(([n, l, c], i) => {
    const t = h("div", "mb-tile", undefined, tiles);
    t.style.setProperty("--accent", c as string);
    t.style.setProperty("--d", `${i * 70}ms`);
    const num = h("div", "mb-tile-n", "0", t);
    h("div", "mb-tile-l", l as string, t);
    countUp(num, n as number);
  });
  sections.push({ id: "overview", label: "Overview", el: top });

  // ---------- activity ----------
  heatmap(card("activity", "Activity, notes edited per day", true), ctx.recs.map((r) => r.mtime));

  // ---------- folders ----------
  sunburst(card("folders", "Folders"), ctx.recs.map((r) => r.path));

  // ---------- tags ----------
  const tags = new Map<string, number>();
  for (const r of ctx.recs) for (const t of r.tags) if (/\p{L}/u.test(t)) tags.set(t, (tags.get(t) || 0) + 1);
  tagBars(card("tags", "Top tags"), tags);

  // ---------- growth ----------
  const sorted = [...ctx.recs].sort((a, b) => a.mtime - b.mtime);
  const monthStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
  const pts: { t: number; notes: number; links: number }[] = [];
  let cn = 0, cl = 0;
  for (const r of sorted) {
    cn++; cl += r.links;
    const m = monthStart(r.mtime);
    const last = pts[pts.length - 1];
    if (last && last.t === m) { last.notes = cn; last.links = cl; } else pts.push({ t: m, notes: cn, links: cl });
  }
  if (pts.length) { const d = new Date(pts[0].t); pts.unshift({ t: new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), notes: 0, links: 0 }); }
  areaChart(card("growth", "Growth"), pts);

  // ---------- project ----------
  const proj = card("project", ctx.projectName || "Project", true);
  const cols = h("div", "mb-cols", undefined, proj);
  const colA = h("div", "mb-col", undefined, cols);
  const colB = h("div", "mb-col", undefined, cols);
  const row = (list: HTMLElement, path: string, label: string, meta: string) => {
    const ok = ctx.exists(path);
    const r = h("div", "mb-link" + (ok ? "" : " mb-missing"), undefined, list);
    h("span", "mb-link-label", label, r);
    h("span", "mb-link-meta", ok ? meta : "missing", r);
    if (ok) r.addEventListener("click", (e) => ctx.open(path, e.ctrlKey || e.metaKey));
  };
  if (ctx.boards.length) {
    h("div", "mb-sub-title", "Status boards", colA);
    const list = h("div", "mb-list", undefined, colA);
    for (const b of ctx.boards) row(list, b.path, b.label, byPath.get(b.path) ? ago(byPath.get(b.path)!.mtime) : "");
  }
  if (ctx.changesFolder) {
    const prefix = ctx.changesFolder.replace(/\/+$/, "") + "/";
    const ch = ctx.recs.filter((r) => r.path.startsWith(prefix)).map((r) => ({ r, t: dateFromTitle(r.title, r.mtime) })).sort((a, b) => b.t - a.t);
    h("div", "mb-sub-title", `Changes, last 6 weeks (${ch.length} notes in all)`, colB);
    timeline(colB, ch.map((c) => ({ t: c.t, title: c.r.title.replace(/^\d{4}-\d{2}-\d{2}\s+/, "") })));
    const list = h("div", "mb-list", undefined, colB);
    for (const c of ch.slice(0, 6)) row(list, c.r.path, c.r.title.replace(/^\d{4}-\d{2}-\d{2}\s+/, ""), ago(c.t));
  }

  // ---------- local graph ----------
  const localBody = card("local", "Open note, links");
  const updateLocal = () => {
    localBody.replaceChildren();
    const g = ctx.graph;
    if (!g) { h("div", "mb-empty-note", "Graph data is not ready.", localBody); return; }
    const ap = ctx.activePath();
    let i = ap ? g.byPath.get(ap) : undefined;
    if (i === undefined || g.adj[i].length === 0) {
      // fall back to the most linked note
      let best = 0;
      for (let k = 1; k < g.nodes.length; k++) if (g.nodes[k].deg > g.nodes[best].deg) best = k;
      if (i === undefined) i = best;
    }
    miniGraph(localBody, g, i, (p, nt) => ctx.open(p, nt));
  };
  updateLocal();

  // ---------- recent + quick links ----------
  const recent = card("recent", "Recent notes");
  const rl = h("div", "mb-list", undefined, recent);
  for (const r of [...ctx.recs].sort((a, b) => b.mtime - a.mtime).slice(0, 10)) {
    const dir = r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/")).split("/").slice(-1)[0] : "";
    row(rl, r.path, r.title, `${dir ? dir + ", " : ""}${ago(r.mtime)}`);
  }
  if (ctx.quickLinks.length) {
    const ql = card("links", "Quick links");
    const list = h("div", "mb-list", undefined, ql);
    for (const l of ctx.quickLinks) row(list, l.path, l.label, "");
  }

  // ---------- rail nav, in page order ----------
  const order = ["overview", "activity", "folders", "tags", "growth", "project", "local", "recent", "links"];
  for (const id of order) {
    const s = sections.find((x) => x.id === id);
    if (!s) continue;
    const a = h("button", "mb-nav-item", s.label.replace(/,.*$/, ""), nav);
    a.addEventListener("click", () => s.el.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  const foot = h("div", "mb-rail-foot", `${ctx.recs.length.toLocaleString()} notes indexed`, rail);
  foot.title = "Sessions can read this vault with the SecondBrain CLI or local API";

  return { updateLocal };
}

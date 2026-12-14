// The Brain view's interface: top bar, glass side panels, View panel, time travel.
import { BrainScene, BrainOptions, ColorBy, DEFAULT_OPTIONS, LAYOUTS, LayoutKind, PALETTES, PALETTE_ORDER } from "./brain3d";
import { h } from "./charts";
import { GraphData } from "./graphdata";

export interface BrainUiCtx {
  open(path: string, newTab: boolean): void;
  activePath(): string | null;
  /** when set, the View button opens this instead of the side panel (the settings live on the Customize page) */
  openView?(): void;
}

export interface BrainApi {
  opts: BrainOptions;
  layouts: typeof LAYOUTS;
  palettes: typeof PALETTES;
  order: string[];
  setForm(id: LayoutKind): void;
  setTheme(id: string): void;
  setGrid(g: GridKind): void;
  colorBy(c: ColorBy): void;
  setAmount(a: number): void;
  apply(): void;
}

export interface BrainUi {
  scene: BrainScene | null;
  api?: BrainApi;
  onFileOpen(path: string): void;
  dispose(): void;
}

const STORE = "secondbrain-3d-options";
const THEME_LABEL: Record<string, string> = { aurora: "Aurora", ember: "Ember", ice: "Ice", synthwave: "Synthwave", classic: "Classic", vascular: "Vascular", mono: "Mono" };

function loadOptions(): Partial<BrainOptions> {
  try {
    const raw = window.localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as Partial<BrainOptions>) : {};
  } catch { return {}; }
}
function saveOptions(o: BrainOptions) {
  try { window.localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* storage can be unavailable */ }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (t: number) => { const d = new Date(t); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };

function sw(parent: HTMLElement, label: string, value: boolean, on: (v: boolean) => void) {
  const row = h("label", "mb-sw-row", undefined, parent);
  h("span", "mb-sw-label", label, row);
  const box = h("input", "mb-sw-input", undefined, row);
  box.type = "checkbox";
  box.checked = value;
  const track = h("span", "mb-sw", undefined, row);
  h("i", "", undefined, track);
  box.addEventListener("change", () => on(box.checked));
  return box;
}

function slider(parent: HTMLElement, label: string, min: number, max: number, value: number, fmt: (v: number) => string, on: (v: number) => void, commitOnly = false) {
  const wrap = h("div", "mb-sl", undefined, parent);
  const top = h("div", "mb-sl-top", undefined, wrap);
  h("span", "", label, top);
  const val = h("span", "mb-sl-val", fmt(value), top);
  const input = h("input", "mb-range", undefined, wrap);
  input.type = "range";
  input.min = String(min); input.max = String(max); input.value = String(value);
  const paint = () => { input.style.setProperty("--p", `${((+input.value - min) / (max - min)) * 100}%`); };
  paint();
  input.addEventListener("input", () => { val.textContent = fmt(+input.value); paint(); if (!commitOnly) on(+input.value); });
  if (commitOnly) input.addEventListener("change", () => on(+input.value));
  return { input, val };
}

export function renderBrain(root: HTMLElement, data: GraphData, ctx: BrainUiCtx): BrainUi {
  root.replaceChildren();
  root.classList.add("mb-brain", "mb-root");

  let scene: BrainScene | null = null;
  const opts: BrainOptions = { ...DEFAULT_OPTIONS, ...loadOptions() };
  if (!LAYOUTS.some((l) => l.id === opts.layout)) opts.layout = "blackhole";
  if (!PALETTES[opts.palette]) opts.palette = "aurora";
  let activeGroup = -1;
  const cleanups: (() => void)[] = [];

  const stage = h("div", "mb-stage", undefined, root);
  const canvasHost = h("div", "mb-stage-canvas", undefined, stage);

  const ui: BrainUi = {
    scene: null,
    onFileOpen(path) { if (follow) scene?.setFocusPath(path); },
    dispose() { cleanups.forEach((f) => f()); scene?.dispose(); scene = null; ui.scene = null; },
  };
  let follow = false;

  if (!data.nodes.length) {
    h("div", "mb-empty-note", "No notes to draw.", stage);
    return ui;
  }

  const setAccent = () => {
    const pal = PALETTES[opts.palette] || PALETTES.aurora;
    root.style.setProperty("--mb-accent", pal[0]);
    root.style.setProperty("--mb-accent-2", pal[1 % pal.length]);
  };
  setAccent();

  // ---------------------------------------------------------------- numbers for the panels
  const N = data.nodes.length, E = data.edges.length;
  const noLinks = data.nodes.filter((n) => n.deg === 0).length;
  const monthKey = (t: number) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); };
  const perMonth = new Map<number, number>();
  for (const nd of data.nodes) perMonth.set(monthKey(nd.mtime), (perMonth.get(monthKey(nd.mtime)) || 0) + 1);
  const busiest = [...perMonth.entries()].sort((a, b) => b[1] - a[1])[0];
  const nowKey = monthKey(Date.now());
  const thisMonth = perMonth.get(nowKey) || 0, lastMonth = perMonth.get(nowKey - 1) || 0;

  // ---------------------------------------------------------------- top bar
  const top = h("div", "mb-topbar", undefined, stage);
  const brand = h("button", "mb-brandchip", undefined, top);
  h("span", "mb-brandmark", undefined, brand);
  const bt = h("span", "mb-brandtext", undefined, brand);
  h("b", "", "SECOND BRAIN", bt);
  h("em", "", `${N.toLocaleString()} notes · ${E.toLocaleString()} links`, bt);

  const searchWrap = h("div", "mb-search", undefined, top);
  const search = h("input", "mb-search-input", undefined, searchWrap);
  search.type = "text";
  search.placeholder = "Search your brain...  ( / )";
  const results = h("div", "mb-search-results", undefined, searchWrap);
  results.style.display = "none";
  const runSearch = () => {
    const q = search.value.trim().toLowerCase();
    results.replaceChildren();
    if (!q) { results.style.display = "none"; return; }
    const hits = data.nodes.map((n, i) => ({ n, i })).filter((x) => x.n.title.toLowerCase().includes(q) || x.n.path.toLowerCase().includes(q))
      .sort((a, b) => b.n.deg - a.n.deg).slice(0, 8);
    if (!hits.length) { h("div", "mb-search-none", "No note matches.", results); results.style.display = "block"; return; }
    for (const x of hits) {
      const r = h("div", "mb-search-row", undefined, results);
      const dot = h("i", "mb-dot", undefined, r); dot.style.background = scene?.groupColor(x.n.group) || "#fff";
      h("span", "mb-search-title", x.n.title, r);
      h("span", "mb-search-meta", x.n.path.includes("/") ? x.n.path.slice(0, x.n.path.lastIndexOf("/")).split("/").slice(-1)[0] : "", r);
      r.addEventListener("click", () => { scene?.setFocusPath(x.n.path); results.style.display = "none"; });
    }
    results.style.display = "block";
  };
  search.addEventListener("input", runSearch);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") (results.firstElementChild as HTMLElement | null)?.click();
    if (e.key === "Escape") { search.value = ""; results.style.display = "none"; search.blur(); }
    e.stopPropagation();
  });

  h("div", "mb-spacer", undefined, top);
  const bTime = h("button", "mb-topbtn", "Time travel", top);
  const bShot = h("button", "mb-topbtn mb-iconbtn", "▣", top);
  bShot.title = "Save a picture";
  const bReset = h("button", "mb-topbtn mb-iconbtn", "↺", top);
  bReset.title = "Reset the camera";
  const bView = h("button", "mb-topbtn mb-viewbtn", "View", top);
  const bEye = h("button", "mb-topbtn mb-iconbtn", "◉", top);
  bEye.title = "Hide or show the panels";

  // ---------------------------------------------------------------- left panel
  const left = h("div", "mb-glass mb-left", undefined, stage);
  h("div", "mb-glass-title", "Areas of the vault", left);
  const areas = h("div", "mb-areas", undefined, left);
  const rows: HTMLElement[] = [];
  const toggleGroup = (i: number) => {
    activeGroup = activeGroup === i ? -1 : i;
    rows.forEach((el, k) => el.classList.toggle("is-on", k === activeGroup));
    scene?.setGroupFilter(activeGroup < 0 ? null : activeGroup);
  };
  const dots: HTMLElement[] = [];
  data.groups.forEach((g, i) => {
    const row = h("button", "mb-area", undefined, areas);
    const dot = h("i", "mb-dot", undefined, row);
    dots.push(dot);
    h("span", "mb-area-name", g.name.replace(/^.*\//, ""), row);
    h("span", "mb-area-count", g.count.toLocaleString(), row);
    row.title = g.name;
    row.addEventListener("click", () => toggleGroup(i));
    rows.push(row);
  });

  const scanHead = h("div", "mb-glass-title mb-split", undefined, left);
  h("span", "", "Brain scan", scanHead);
  const scanHide = h("button", "mb-linkbtn", "Hide", scanHead);
  const scan = h("div", "mb-scan", undefined, left);
  const tile = (n: string, l: string) => { const t = h("div", "mb-scan-tile", undefined, scan); h("b", "", n, t); h("span", "", l, t); };
  tile(N.toLocaleString(), "notes"); tile(E.toLocaleString(), "links"); tile((E ? (E * 2) / N : 0).toFixed(1), "avg links");
  scanHide.addEventListener("click", () => { const hide = scan.style.display !== "none"; scan.style.display = hide ? "none" : "grid"; scanHide.textContent = hide ? "Show" : "Hide"; });

  h("div", "mb-glass-title", "Most connected", left);
  const hubs = h("div", "mb-hubs", undefined, left);
  data.nodes.map((_, i) => i).sort((a, b) => data.nodes[b].deg - data.nodes[a].deg).slice(0, 6).forEach((i, k) => {
    const nd = data.nodes[i];
    const row = h("button", "mb-hub", undefined, hubs);
    h("span", "mb-hub-rank", String(k + 1), row);
    h("span", "mb-hub-name", nd.title, row);
    h("span", "mb-area-count", String(nd.deg), row);
    row.title = `${nd.path}\nClick to focus. Ctrl+click opens the note.`;
    row.addEventListener("click", (e) => { if (e.ctrlKey || e.metaKey) ctx.open(nd.path, true); else scene?.setFocusPath(nd.path); });
  });

  h("div", "mb-glass-title", "Insights", left);
  const ins = h("div", "mb-insights", undefined, left);
  h("div", "", `${noLinks.toLocaleString()} note${noLinks === 1 ? "" : "s"} with no links yet.`, ins);
  if (busiest) {
    const d = new Date(Math.floor(busiest[0] / 12), busiest[0] % 12, 1);
    const l = h("div", "", "Busiest month: ", ins); h("b", "", `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, l); l.append(` · ${busiest[1].toLocaleString()} notes`);
  }
  const tm = h("div", "", "This month: ", ins);
  h("b", "", `${thisMonth.toLocaleString()} edited`, tm);
  tm.append(` · ${lastMonth.toLocaleString()} last month`);

  h("div", "mb-hint", "Click a dot to read it. Ctrl-click opens a tab. Drag to turn. Scroll to zoom. Double-click focuses a note, Esc clears. Keys 1 to 0 switch the form.", left);

  // ---------------------------------------------------------------- View panel
  const right = h("div", "mb-glass mb-right", undefined, stage);
  const rh = h("div", "mb-right-head", undefined, right);
  h("span", "mb-glass-title", "View", rh);
  const rclose = h("button", "mb-linkbtn", "×", rh);

  h("div", "mb-glass-title", "Theme", right);
  const themes = h("div", "mb-themes", undefined, right);
  const themeBtns: Record<string, HTMLElement> = {};
  for (const id of PALETTE_ORDER) {
    const b = h("button", "mb-theme", undefined, themes);
    const orb = h("i", "mb-orb", undefined, b);
    const pal = PALETTES[id];
    orb.style.background = `radial-gradient(circle at 30% 28%, #fff8 0, transparent 35%), linear-gradient(135deg, ${pal[0]}, ${pal[1 % pal.length]} 55%, ${pal[2 % pal.length]})`;
    h("span", "", THEME_LABEL[id], b);
    b.addEventListener("click", () => {
      opts.palette = id; scene?.setPalette(id); setAccent(); refreshThemes(); refreshDots(); saveOptions(opts);
    });
    themeBtns[id] = b;
  }
  const refreshThemes = () => { for (const id of PALETTE_ORDER) themeBtns[id].classList.toggle("is-on", id === opts.palette); };
  refreshThemes();

  h("div", "mb-glass-title", "Form", right);
  const forms = h("div", "mb-forms", undefined, right);
  const formBtns: Record<string, HTMLElement> = {};
  const shapeVal = { el: null as HTMLElement | null };
  const setForm = (id: LayoutKind) => {
    if (id === "human" && opts.palette !== "vascular") themeBtns["vascular"]?.click();
    opts.layout = id; scene?.setLayout(id); refreshForms(); saveOptions(opts);
  };
  LAYOUTS.forEach((l, k) => {
    const b = h("button", "mb-form", undefined, forms);
    h("span", "", l.label, b);
    h("sup", "", String((k + 1) % 10), b);
    b.addEventListener("click", () => setForm(l.id));
    formBtns[l.id] = b;
  });
  const refreshForms = () => {
    for (const l of LAYOUTS) formBtns[l.id].classList.toggle("is-on", l.id === opts.layout);
    if (shapeVal.el) shapeVal.el.textContent = LAYOUTS.find((l) => l.id === opts.layout)?.label || "";
  };

  const shape = slider(right, "Shape", 0, 100, Math.round(opts.amount * 100), (v) => `${v}%`, (v) => { opts.amount = v / 100; scene?.setAmount(opts.amount); saveOptions(opts); }, true);
  shapeVal.el = shape.val;
  slider(right, "Spread", 0, 100, Math.round(((opts.spread - 1) / 0.9) * 100), (v) => `${v}%`, (v) => { opts.spread = 1 + (v / 100) * 0.9; scene && (scene.opt.spread = opts.spread, scene.applyOptions()); saveOptions(opts); });
  refreshForms();

  h("div", "mb-glass-title", "Groups", right);
  const sel = h("div", "mb-sel-row", undefined, right);
  h("span", "", "Color by", sel);
  const colorSel = h("select", "mb-select", undefined, sel);
  for (const [v, t] of [["folder", "Folder"], ["age", "Age"], ["links", "Links"]]) { const o = h("option", "", t, colorSel); o.value = v; }
  colorSel.value = opts.colorBy;
  colorSel.addEventListener("change", () => { opts.colorBy = colorSel.value as ColorBy; scene?.setColorBy(opts.colorBy); saveOptions(opts); });

  h("div", "mb-glass-title", "Show", right);
  const apply = () => { if (scene) { Object.assign(scene.opt, { notes: opts.notes, body: opts.body, labels: opts.labels, links: opts.links, pulses: opts.pulses, rotate: opts.rotate, speed: opts.speed, size: opts.size, glow: opts.glow, spread: opts.spread }); scene.applyOptions(); } saveOptions(opts); };
  sw(right, "Body", opts.body, (v) => { opts.body = v; apply(); });
  sw(right, "Notes", opts.notes, (v) => { opts.notes = v; apply(); });
  sw(right, "Labels", opts.labels, (v) => { opts.labels = v; apply(); });
  sw(right, "All links", opts.links > 0.7, (v) => { opts.links = v ? 1 : 0.35; apply(); });
  sw(right, "Pulses", opts.pulses, (v) => { opts.pulses = v; apply(); });
  ui.api = { opts, layouts: LAYOUTS, palettes: PALETTES, order: PALETTE_ORDER, setForm, setTheme: (id) => themeBtns[id]?.click(), setGrid: (g) => { opts.grid = g; scene?.setGrid(g); saveOptions(opts); }, colorBy: (c) => { opts.colorBy = c; scene?.setColorBy(c); colorSel.value = c; saveOptions(opts); }, setAmount: (a) => { opts.amount = a; scene?.setAmount(a); saveOptions(opts); }, apply };

  h("div", "mb-glass-title", "Motion", right);
  sw(right, "Turning", opts.rotate, (v) => { opts.rotate = v; apply(); });
  slider(right, "Speed", 10, 300, Math.round(opts.speed * 100), (v) => `${v}%`, (v) => { opts.speed = v / 100; apply(); });

  h("div", "mb-glass-title", "Drawn", right);
  slider(right, "Point size", 40, 220, Math.round(opts.size * 100), (v) => `${v}%`, (v) => { opts.size = v / 100; apply(); });
  slider(right, "Glow", 0, 200, Math.round(opts.glow * 100), (v) => `${v}%`, (v) => { opts.glow = v / 100; apply(); });

  // ---------------------------------------------------------------- time travel bar
  const timebar = h("div", "mb-glass mb-timebar", undefined, stage);
  timebar.style.display = "none";
  const play = h("button", "mb-topbtn mb-iconbtn", "▶", timebar);
  const tl = h("input", "mb-range mb-time", undefined, timebar);
  tl.type = "range"; tl.min = "0"; tl.max = "1000"; tl.value = "1000";
  const tlab = h("span", "mb-time-label", "", timebar);
  let playing = false, raf = 0;
  const showTime = () => {
    const f = +tl.value / 1000;
    tl.style.setProperty("--p", `${f * 100}%`);
    const t = scene ? scene.tMin + (scene.tMax - scene.tMin) * f : Date.now();
    tlab.textContent = f >= 0.999 ? `${fmtDate(scene?.tMax ?? Date.now())} (now)` : fmtDate(t);
    scene?.setTime(f);
  };
  const stopPlay = () => { playing = false; play.textContent = "▶"; cancelAnimationFrame(raf); };
  const stepPlay = (last: number) => (now: number) => {
    if (!playing) return;
    const v = Math.min(1000, +tl.value + ((now - last) / 12000) * 1000);
    tl.value = String(v); showTime();
    if (v >= 1000) { stopPlay(); return; }
    raf = requestAnimationFrame(stepPlay(now));
  };
  play.addEventListener("click", () => {
    if (playing) { stopPlay(); return; }
    if (+tl.value >= 999) tl.value = "0";
    playing = true; play.textContent = "❚❚";
    raf = requestAnimationFrame(stepPlay(performance.now()));
  });
  tl.addEventListener("input", () => { stopPlay(); showTime(); });
  bTime.addEventListener("click", () => {
    const open = timebar.style.display === "none";
    timebar.style.display = open ? "flex" : "none";
    bTime.classList.toggle("is-on", open);
    if (!open) { stopPlay(); tl.value = "1000"; scene?.setTime(1); } else showTime();
  });
  cleanups.push(() => cancelAnimationFrame(raf));

  // ---------------------------------------------------------------- panel visibility
  let viewOpen = !ctx.openView && (root.clientWidth === 0 || root.clientWidth >= 980);
  let leftOpen = root.clientWidth === 0 || root.clientWidth >= 760;
  let eyeHidden = false;
  const showPanels = () => {
    left.style.display = leftOpen && !eyeHidden ? "block" : "none";
    right.style.display = viewOpen && !eyeHidden ? "block" : "none";
    bView.classList.toggle("is-on", viewOpen && !ctx.openView);
    top.style.display = eyeHidden ? "none" : "flex";
    eyeBtnShow.style.display = eyeHidden ? "flex" : "none";
  };
  const eyeBtnShow = h("button", "mb-topbtn mb-iconbtn mb-eye-show", "◉", stage);
  eyeBtnShow.addEventListener("click", () => { eyeHidden = false; showPanels(); });
  bView.addEventListener("click", () => { if (ctx.openView) { ctx.openView(); return; } viewOpen = !viewOpen; showPanels(); });
  rclose.addEventListener("click", () => { viewOpen = false; showPanels(); });
  brand.addEventListener("click", () => { leftOpen = !leftOpen; showPanels(); });
  bEye.addEventListener("click", () => { eyeHidden = true; showPanels(); });
  showPanels();

  // ---------------------------------------------------------------- scene
  scene = new BrainScene(canvasHost, data, {
    open: (path, newTab) => ctx.open(path, newTab),
    groupPicked: (g) => toggleGroup(g),
  }, opts);
  ui.scene = scene;
  const refreshDots = () => { dots.forEach((d, i) => { d.style.background = scene?.groupColor(i) || "#fff"; }); };
  refreshDots();

  bShot.addEventListener("click", () => {
    if (!scene) return;
    const a = document.createElement("a");
    const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
    a.href = scene.capture();
    a.download = `brain-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
    a.click();
  });
  bReset.addEventListener("click", () => scene?.resetView());

  // ---------------------------------------------------------------- keys
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    if (e.key === "Escape") { follow = false; scene?.clearFocus(); return; }
    if (e.key === "/") { e.preventDefault(); search.focus(); return; }
    const idx = e.key === "0" ? 9 : "123456789".indexOf(e.key);
    if (idx >= 0 && idx < LAYOUTS.length) setForm(LAYOUTS[idx].id);
  };
  root.tabIndex = 0;
  root.addEventListener("keydown", onKey);
  cleanups.push(() => root.removeEventListener("keydown", onKey));
  return ui;
}

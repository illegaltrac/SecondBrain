// The 3D knowledge graph. Pure three.js.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GraphData, PALETTE } from "./graphdata";

export type LayoutKind = "blackhole" | "clusters" | "galaxy" | "solar" | "brain" | "human" | "timeline" | "radial" | "orbs" | "blocks" | "year" | "helix" | "globe" | "tree" | "mountains" | "rings";
// shapes where folders are mixed together, so a label at each folder's centre would only pile up in the middle
const NO_PILLS = new Set<LayoutKind>(["blackhole", "human", "galaxy", "tree", "mountains", "rings"]);
export type GridKind = "none" | "grid" | "polar" | "dots";
export type ColorBy = "folder" | "age" | "links";

export const LAYOUTS: { id: LayoutKind; label: string }[] = [
  { id: "blackhole", label: "Black hole" },
  { id: "galaxy", label: "Galaxy" },
  { id: "brain", label: "Brain" },
  { id: "solar", label: "Solar system" },
  { id: "human", label: "Anatomy" },
  { id: "helix", label: "DNA helix" },
  { id: "globe", label: "Planet" },
  { id: "year", label: "Time spiral" },
  { id: "blocks", label: "Writing city" },
  { id: "orbs", label: "Cells" },
  { id: "radial", label: "Network ring" },
  { id: "clusters", label: "Meaning map" },
  { id: "tree", label: "Tree" },
  { id: "mountains", label: "Mountains" },
  { id: "rings", label: "Year rings" },
];

export const PALETTES: Record<string, string[]> = {
  aurora: ["#3dff9a", "#00d4ff", "#4aa8ff", "#ffb347", "#b6ff4a", "#35e6e6", "#ffd24a", "#7fd0ff", "#a3ff8f", "#ff8f6b", "#6bffe3"],
  ember: ["#ff7a59", "#ffb347", "#ff5e8a", "#c77dff", "#ffd166", "#ff9f1c", "#f15bb5", "#9b5de5", "#fee440", "#ef476f", "#f8961e"],
  ice: ["#7df9ff", "#5aa9ff", "#b8c0ff", "#9ad1ff", "#c8f7ff", "#7b9bff", "#a0e7ff", "#d0b8ff", "#6ee7d8", "#8ecae6", "#bde0fe"],
  synthwave: ["#ff2bd6", "#00e5ff", "#a56bff", "#ff7849", "#fff275", "#4d6bff", "#ff5fa2", "#35ffc8", "#d07bff", "#ff9bd5", "#7affff"],
  classic: PALETTE,
  vascular: ["#ff3b4e", "#ff6a7a", "#3d8bff", "#ffd0c8", "#b01030", "#6aa8ff", "#ff9a8a", "#2a4fd8", "#ffb3b3", "#d9264a", "#9ec5ff"],
  mono: ["#f2f5ff", "#cfd6ee", "#aab3d6", "#e3e8fa", "#9aa4cc", "#d8def5", "#bcc5e6", "#8e99c4", "#eef1ff", "#b3bbdc", "#c6cdea"],
};
export const PALETTE_ORDER = ["aurora", "ember", "ice", "synthwave", "classic", "vascular", "mono"];
const OTHER = "#6f7fa6";

export interface BrainOptions {
  layout: LayoutKind;
  palette: string;
  colorBy: ColorBy;
  glow: number;
  size: number;
  links: number;
  speed: number;
  spread: number;
  notes: boolean;
  body: boolean;
  amount: number;
  labels: boolean;
  pulses: boolean;
  rotate: boolean;
  grid: GridKind;
}

export const DEFAULT_OPTIONS: BrainOptions = {
  layout: "blackhole", palette: "aurora", colorBy: "folder", glow: 0.4, size: 1, links: 1, speed: 1, spread: 1,
  notes: true, body: true, amount: 1, labels: true, pulses: true, rotate: true, grid: "none",
};

export interface BrainCallbacks {
  open(path: string, newTab: boolean): void;
  groupPicked?(g: number): void;
  focusChanged?(path: string | null): void;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aSeed;
uniform float uScale;
uniform float uTime;
uniform float uSizeMul;
uniform float uAlphaMul;
uniform float uSizeBoost;
uniform float uHaze;
uniform float uHoleOn;
uniform vec3 uHoleC;
uniform float uHoleR;
varying vec3 vColor;
varying float vAlpha;
varying float vHub;
void main() {
  vColor = aColor;
  if (uHaze > 0.5 && fract(aSeed * 8.0) > 0.125) { gl_Position = vec4(3.0, 3.0, 3.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  if (uHoleOn > 0.5 && mv.z < uHoleC.z - 1.0 && length(mv.xy - uHoleC.xy) < uHoleR) { gl_Position = vec4(3.0, 3.0, 3.0, 1.0); gl_PointSize = 0.0; return; }
  float tw = 0.84 + 0.16 * sin(uTime * 1.7 + aSeed * 31.0);
  float fade = clamp(1.3 - (-mv.z) / 2300.0, 0.42, 1.0);
  vAlpha = aAlpha * tw * fade * uAlphaMul;
  vHub = smoothstep(7.0, 14.0, aSize);
  gl_PointSize = clamp(aSize * uSizeMul * uSizeBoost * uScale / -mv.z, 1.5, 220.0);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vHub;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float halo = exp(-d * d * 7.0);
  float core = smoothstep(0.2, 0.04, d);
  vec3 col = vColor * halo * 0.5 + mix(vColor, vec3(1.0), 0.5) * core * (0.32 + 0.5 * vHub);
  gl_FragColor = vec4(col * vAlpha, 1.0);
}`;

const SCREEN = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcColorFactor,
} as const;

const DIM = 0.05;
const GOLD = "#ffd36b";

type Frame = { target: THREE.Vector3; dir: THREE.Vector3; dist: number };

export class BrainScene {
  opt: BrainOptions;
  /** First and last note dates, for the time slider. */
  readonly tMin: number;
  readonly tMax: number;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private scene = new THREE.Scene();
  private world = new THREE.Group();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private force: Float32Array;
  private baseSize: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private colors: Float32Array;
  private seeds: Float32Array;
  private centers: Float32Array;
  private rank: Int32Array;
  private forcePos: Float32Array | null = null;
  private pointMat: THREE.ShaderMaterial;
  private pointsGeo: THREE.BufferGeometry;
  private lineGeo: THREE.BufferGeometry;
  private linePos: Float32Array;
  private lineCol: Float32Array;
  private lines: THREE.LineSegments;
  private backdrop = new THREE.Group();
  private nebula = new THREE.Group();
  private rings = new THREE.Group();
  private hole = new THREE.Group();
  private holeU = { on: { value: 0 }, c: { value: new THREE.Vector3() }, r: { value: 150 } };
  private agentMarks: { i: number; who: string; t0: number; el: HTMLElement }[] = [];
  private trail: THREE.Line | null = null;
  private holeHorizon: THREE.Sprite | null = null;
  private planetGlow: THREE.Sprite[] = [];
  private tmpP = new THREE.Vector3();

  // pulses: tiny lights that travel along links
  private readonly P = 420;
  private pFrom: Int32Array;
  private pTo: Int32Array;
  private pT: Float32Array;
  private pSpd: Float32Array;
  private pGeo: THREE.BufferGeometry;
  private pPos: Float32Array;
  private pAlpha: Float32Array;
  private pColor: Float32Array;
  private pSize: Float32Array;
  private pSeed: Float32Array;
  private pointsObj: THREE.Points;
  private hazeObj: THREE.Points;
  private hazeMat: THREE.ShaderMaterial;
  private pulseObj: THREE.Points;
  private startPos: Float32Array;
  private pills: { el: HTMLElement; g: number }[] = [];
  private pillWrap: HTMLElement;
  private centroid: Float32Array;
  private byGroupIdx: number[][] = [];
  private morphDur = 1700;
  private frameNo = 0;

  private labelWrap: HTMLElement;
  private labelIdx: number[] = [];
  private labelEls: HTMLElement[] = [];
  private tip: HTMLElement;

  // layout state
  private targets: Float32Array | null = null;
  private morphFrom: Float32Array | null = null;
  private morphT0 = 0;
  private morphing = false;
  private planetOf: Int32Array;
  private planets: { g: number; R: number; rho: number; w: number; a0: number; tilt: number }[] = [];
  private sunMask: Uint8Array;
  private solarT = 0;
  private lenScale = 110;
  private timeCut = Infinity;

  private raf = 0;
  private ro: ResizeObserver;
  private disposed = false;
  private iter = 0;
  private readonly maxIter = 180;
  private hover = -1;
  private sticky = -1;
  private groupFilter = -1;
  private resumeTimer = 0;
  private downX = 0;
  private downY = 0;
  private lastT = 0;
  private fly: { t0: number; fp: THREE.Vector3; tp: THREE.Vector3; ft: THREE.Vector3; tt: THREE.Vector3 } | null = null;
  private tmp = new THREE.Vector3();
  private cleanups: (() => void)[] = [];

  constructor(private container: HTMLElement, private data: GraphData, private cb: BrainCallbacks, options?: Partial<BrainOptions>) {
    this.opt = { ...DEFAULT_OPTIONS, ...(options || {}) };
    if (!PALETTES[this.opt.palette]) this.opt.palette = "aurora";
    const n = (this.n = data.nodes.length);
    container.classList.add("mb-3d");

    let tmin = Infinity, tmax = -Infinity;
    for (const nd of data.nodes) { if (nd.mtime < tmin) tmin = nd.mtime; if (nd.mtime > tmax) tmax = nd.mtime; }
    this.tMin = Number.isFinite(tmin) ? tmin : Date.now() - 86400000;
    this.tMax = Number.isFinite(tmax) ? tmax : Date.now();

    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    this.renderer.setClearColor(BrainScene.BG[this.opt.palette] ?? 0x02030a, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, (window as unknown as { __SB_PR?: number }).__SB_PR || 1.25));
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.classList.add("mb-3d-canvas");

    this.camera = new THREE.PerspectiveCamera(55, 1, 1, 400000);
    this.camera.position.set(0, 240, 600);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.autoRotate = this.opt.rotate;
    this.controls.autoRotateSpeed = 0.35 * this.opt.speed;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 120000;
    this.controls.zoomSpeed = 1.4;
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; window.clearTimeout(this.resumeTimer); this.fly = null; });
    this.controls.addEventListener("end", () => {
      window.clearTimeout(this.resumeTimer);
      this.resumeTimer = window.setTimeout(() => { this.controls.autoRotate = this.opt.rotate; }, 5000);
    });

    // ---- per-node arrays ----
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.force = new Float32Array(n * 3);
    this.baseSize = new Float32Array(n);
    this.sizes = new Float32Array(n);
    this.alphas = new Float32Array(n).fill(1);
    this.colors = new Float32Array(n * 3);
    this.seeds = new Float32Array(n);
    this.rank = new Int32Array(n);
    this.planetOf = new Int32Array(n).fill(-1);
    this.sunMask = new Uint8Array(n);
    const rnd = mulberry32(20261213);
    data.nodes.forEach((nd, i) => {
      this.baseSize[i] = 3.4 + Math.min(10, Math.sqrt(nd.deg) * 1.5);
      this.sizes[i] = this.baseSize[i];
      this.seeds[i] = rnd();
    });
    const byGroup: number[][] = data.groups.map(() => []);
    data.nodes.forEach((nd, i) => byGroup[nd.group]?.push(i));
    this.byGroupIdx = byGroup;
    this.centroid = new Float32Array(data.groups.length * 3);
    byGroup.forEach((arr) => { arr.sort((a, b) => data.nodes[b].deg - data.nodes[a].deg); arr.forEach((i, r) => { this.rank[i] = r; }); });
    this.applyColors();

    // ---- start layout (used by "Clusters"): cluster centres on a spiral, nodes scattered around them ----
    const G = Math.max(1, data.groups.length);
    this.centers = new Float32Array(G * 3);
    for (let g = 0; g < G; g++) {
      const ang = g * 2.399963;
      const r = 90 + 70 * Math.sqrt(g);
      this.centers[g * 3] = Math.cos(ang) * r;
      this.centers[g * 3 + 1] = (rnd() - 0.5) * 60;
      this.centers[g * 3 + 2] = Math.sin(ang) * r;
    }
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
    data.nodes.forEach((nd, i) => {
      const cnt = data.groups[nd.group]?.count || 1;
      const spread = 12 + Math.cbrt(cnt) * 7;
      this.pos[i * 3] = this.centers[nd.group * 3] + gauss() * spread;
      this.pos[i * 3 + 1] = this.centers[nd.group * 3 + 1] + gauss() * spread * 0.7;
      this.pos[i * 3 + 2] = this.centers[nd.group * 3 + 2] + gauss() * spread;
    });

    // ---- points ----
    this.pointsGeo = new THREE.BufferGeometry();
    this.pointsGeo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.pointsGeo.setAttribute("aColor", new THREE.BufferAttribute(this.colors, 3));
    this.pointsGeo.setAttribute("aSize", new THREE.BufferAttribute(this.sizes, 1));
    this.pointsGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alphas, 1));
    this.pointsGeo.setAttribute("aSeed", new THREE.BufferAttribute(this.seeds, 1));
    this.pointMat = new THREE.ShaderMaterial({
      uniforms: { uHoleOn: this.holeU.on, uHoleC: this.holeU.c, uHoleR: this.holeU.r, uScale: { value: 700 }, uTime: { value: 0 }, uSizeMul: { value: this.opt.size }, uAlphaMul: { value: 1 }, uSizeBoost: { value: 1 }, uHaze: { value: 0 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false, ...SCREEN,
    });
    this.pointsObj = new THREE.Points(this.pointsGeo, this.pointMat);
    this.pointsObj.frustumCulled = false;
    // a soft, large, faint copy of the points: it fills a shape with mist, like a volume of light
    this.hazeMat = this.pointMat.clone();
    this.hazeMat.uniforms = THREE.UniformsUtils.clone(this.pointMat.uniforms);
    this.hazeMat.uniforms.uAlphaMul.value = 0.012;
    this.hazeMat.uniforms.uHaze.value = 1;
    this.hazeMat.uniforms.uSizeBoost.value = 3.6;
    this.hazeObj = new THREE.Points(this.pointsGeo, this.hazeMat);
    this.hazeObj.frustumCulled = false;
    this.startPos = this.pos.slice();

    // ---- edges ----
    const E = data.edges.length;
    this.linePos = new Float32Array(E * 6);
    this.lineCol = new Float32Array(E * 6);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute("position", new THREE.BufferAttribute(this.linePos, 3));
    this.lineGeo.setAttribute("color", new THREE.BufferAttribute(this.lineCol, 3));
    this.lines = new THREE.LineSegments(this.lineGeo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, depthTest: false, ...SCREEN,
    }));
    this.lines.frustumCulled = false;

    // ---- pulses ----
    const P = this.P;
    this.pFrom = new Int32Array(P).fill(-1); this.pTo = new Int32Array(P).fill(-1); this.pT = new Float32Array(P); this.pSpd = new Float32Array(P);
    this.pPos = new Float32Array(P * 3); this.pAlpha = new Float32Array(P); this.pColor = new Float32Array(P * 3);
    this.pSize = new Float32Array(P).fill(4.2); this.pSeed = new Float32Array(P);
    for (let k = 0; k < P; k++) { this.pSeed[k] = rnd(); this.respawn(k, rnd, true); }
    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3));
    this.pGeo.setAttribute("aColor", new THREE.BufferAttribute(this.pColor, 3));
    this.pGeo.setAttribute("aSize", new THREE.BufferAttribute(this.pSize, 1));
    this.pGeo.setAttribute("aAlpha", new THREE.BufferAttribute(this.pAlpha, 1));
    this.pGeo.setAttribute("aSeed", new THREE.BufferAttribute(this.pSeed, 1));
    this.pulseObj = new THREE.Points(this.pGeo, this.pointMat);
    this.pulseObj.frustumCulled = false;

    // ---- backdrop: stars (two layers) and soft nebula clouds ----
    const mkStars = (count: number, r0: number, r1: number, size: number, op: number, color: number) => {
      const sp = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, rr = r0 + rnd() * (r1 - r0), s = Math.sqrt(1 - u * u);
        sp[i * 3] = Math.cos(th) * s * rr; sp[i * 3 + 1] = u * rr; sp[i * 3 + 2] = Math.sin(th) * s * rr;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
      return new THREE.Points(sg, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, transparent: true, opacity: op, depthWrite: false }));
    };
    this.backdrop.add(mkStars(2200, 1500, 2600, 1.2, 0.5, 0x8da2ff), mkStars(380, 900, 1500, 2.2, 0.75, 0xcfe0ff), this.nebula);
    this.buildNebula(rnd);

    this.world.add(this.hole, this.rings, this.hazeObj, this.lines, this.pointsObj, this.pulseObj);
    this.scene.add(this.backdrop, this.world);
    this.rings.visible = false;
    this.buildHole();
    if (this.opt.grid && this.opt.grid !== "none") this.setGrid(this.opt.grid);

    // ---- post: bloom ----
    try {
      if ((window as unknown as { __SB_LOW?: boolean }).__SB_LOW) throw new Error("low graphics: bloom off");
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.opt.glow, 0.55, 0.62);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } catch (e) {
      console.warn("SecondBrain: bloom not available, drawing without it", e);
      this.composer = null; this.bloom = null;
    }

    // ---- overlays ----
    this.labelWrap = document.createElement("div");
    this.labelWrap.className = "mb-3d-labels";
    container.appendChild(this.labelWrap);
    this.labelIdx = data.nodes.map((_, i) => i).sort((a, b) => data.nodes[b].deg - data.nodes[a].deg).slice(0, 26).filter((i) => data.nodes[i].deg > 0);
    for (const i of this.labelIdx) {
      const el = document.createElement("div");
      el.className = "mb-3d-label";
      el.textContent = data.nodes[i].title.length > 28 ? data.nodes[i].title.slice(0, 27) + "…" : data.nodes[i].title;
      this.labelWrap.appendChild(el);
      this.labelEls.push(el);
    }
    this.pillWrap = document.createElement("div");
    this.pillWrap.className = "mb-3d-pills";
    container.appendChild(this.pillWrap);
    data.groups.forEach((g, gi) => {
      const el = document.createElement("div");
      el.className = "mb-3d-pill";
      const dot = document.createElement("i");
      const nm = document.createElement("span");
      nm.textContent = g.name.replace(/^.*\//, "");
      const ct = document.createElement("b");
      ct.textContent = String(g.count);
      el.append(dot, nm, ct);
      el.addEventListener("click", () => this.cb.groupPicked?.(gi));
      this.pillWrap.appendChild(el);
      this.pills.push({ el, g: gi });
    });
    this.tip = document.createElement("div");
    this.tip.className = "mb-3d-tip";
    this.tip.style.display = "none";
    container.appendChild(this.tip);
    const vig = document.createElement("div");
    vig.className = "mb-3d-vignette";
    container.appendChild(vig);

    this.updateLines();
    this.applyVisibility();

    // ---- events ----
    const dom = this.renderer.domElement;
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void) => {
      dom.addEventListener(t, f as EventListener);
      this.cleanups.push(() => dom.removeEventListener(t, f as EventListener));
    };
    let moveQueued = false;
    on("pointermove", (e) => {
      if (e.buttons) { this.setHover(-1); return; }
      if (moveQueued) return;
      moveQueued = true;
      const rect = dom.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      requestAnimationFrame(() => {
        moveQueued = false;
        if (this.disposed) return;
        this.setHover(this.pick(px, py));
        this.showTip(px, py);
      });
    });
    on("pointerleave", () => { this.setHover(-1); this.tip.style.display = "none"; });
    on("pointerdown", (e) => { this.downX = e.clientX; this.downY = e.clientY; });
    on("pointerup", (e) => {
      if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) return;
      const rect = dom.getBoundingClientRect();
      const i = this.pick(e.clientX - rect.left, e.clientY - rect.top);
      if (i >= 0) this.cb.open(this.data.nodes[i].path, e.ctrlKey || e.metaKey);
    });
    on("dblclick", (e) => {
      const rect = dom.getBoundingClientRect();
      const i = this.pick(e.clientX - rect.left, e.clientY - rect.top);
      if (i >= 0) this.setSticky(i); else this.clearFocus();
    });

    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(container);
    this.onResize();
    this.applyOptions();
    // start in the chosen layout without animating from the scattered start
    const first = this.opt.layout;
    this.opt.layout = "clusters";
    if (first !== "clusters") { this.forcePos = null; this.setLayout(first, true); }
    this.frame();
  }

  // ================================================================== public

  setFocusPath(path: string | null) {
    const i = path ? this.data.byPath.get(path) ?? -1 : -1;
    if (i < 0) { this.clearFocus(); return; }
    this.setSticky(i);
  }

  clearFocus() {
    if (this.sticky < 0) return;
    this.sticky = -1;
    this.applyVisibility();
    this.cb.focusChanged?.(null);
  }

  setGroupFilter(g: number | null) {
    this.groupFilter = g === null ? -1 : g;
    this.applyVisibility();
  }

  flyToPath(path: string) {
    const i = this.data.byPath.get(path);
    if (i !== undefined) this.flyTo(i);
  }

  groupColor(g: number): string {
    const info = this.data.groups[g];
    if (info && info.name === "other folders") return OTHER;
    const pal = PALETTES[this.opt.palette] || PALETTES.aurora;
    return pal[g % pal.length];
  }

  /** Show only notes written up to this point in time (0 to 1 of the vault's history). 1 shows everything. */
  setTime(frac: number) {
    this.timeCut = frac >= 0.999 ? Infinity : this.tMin + (this.tMax - this.tMin) * frac;
    this.applyVisibility();
  }

  setPalette(name: string) {
    if (!PALETTES[name]) return;
    this.opt.palette = name;
    if (this.gridObj) this.setGrid(this.opt.grid);
    this.applyColors();
    this.applyTheme();
    this.applyVisibility();
    if (this.opt.layout === "solar") this.buildRings();
    if (this.opt.layout === "galaxy") this.buildGalaxyRings();
  }

  setColorBy(c: ColorBy) {
    this.opt.colorBy = c;
    this.applyColors();
    this.applyVisibility();
  }

  /** Re-apply option values after changing this.opt (glow, size, links, speed, spread, labels, pulses, notes, rotate). */
  applyOptions() {
    this.pointMat.uniforms.uSizeMul.value = this.opt.size * (this.opt.layout === "blackhole" ? 1.7 : 1);
    if (this.bloom) this.bloom.strength = this.opt.glow;
    this.controls.autoRotate = this.opt.rotate && !this.fly;
    this.controls.autoRotateSpeed = 0.35 * this.opt.speed;
    this.pulseObj.visible = this.opt.pulses;
    this.pointsObj.visible = this.opt.notes;
    this.hazeObj.visible = this.opt.body;
    this.hazeMat.uniforms.uSizeMul.value = this.opt.size;
    this.labelWrap.style.display = this.opt.labels ? "block" : "none";
    this.pillWrap.style.display = this.opt.labels ? "block" : "none";
    this.world.scale.setScalar(this.opt.spread);
    this.applyVisibility();
  }

  setLayout(kind: LayoutKind, instant = false) {
    if (kind === this.opt.layout && !instant) return;
    if (this.opt.layout === "clusters") this.forcePos = this.pos.slice();
    this.opt.layout = kind;
    this.lenScale = kind === "clusters" ? 110 : kind === "solar" ? 26 : kind === "blackhole" ? 14 : kind === "human" ? 40 : kind === "timeline" || kind === "year" ? 140 : 70;
    if (kind === "clusters" && !this.forcePos) this.iter = 0;
    this.startMorph(instant ? 1 : this.morphDurDefault);
    this.buildTargets(kind);
    this.targetsEff = this.makeEff();
    this.rings.visible = kind === "solar" || kind === "galaxy";
    if (kind === "galaxy") this.buildGalaxyRings();
    this.applyColors();
    this.applyVisibility();
    this.flyToFrame(this.frameFor(kind), instant);
  }

  private readonly morphDurDefault = 1700;
  private targetsEff: Float32Array | null = null;

  private startMorph(ms: number) {
    this.morphFrom = this.pos.slice();
    this.morphT0 = performance.now();
    this.morphDur = ms;
    this.morphing = true;
  }

  /** Targets blended with where the notes were before any shape ("shape strength"). */
  private makeEff(): Float32Array | null {
    if (!this.targets) return null;
    const amt = this.opt.amount;
    if (this.opt.layout === "solar" || amt >= 0.995) return this.targets;
    const base = this.opt.layout === "clusters" ? this.targets : this.forcePos || this.startPos;
    const out = new Float32Array(this.targets.length);
    for (let i = 0; i < out.length; i++) out[i] = base[i] + (this.targets[i] - base[i]) * amt;
    return out;
  }

  setAmount(a: number) {
    this.opt.amount = a;
    if (this.opt.layout === "clusters" || this.opt.layout === "solar") return;
    this.startMorph(600);
    this.targetsEff = this.makeEff();
  }

  resetView() { this.flyToFrame(this.frameFor(this.opt.layout), false); }

  /** Current picture as a PNG data URL. */
  capture(): string {
    if (this.composer && this.opt.glow > 0.01) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.resumeTimer);
    this.ro.disconnect();
    this.cleanups.forEach((f) => f());
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      const kill = (x: THREE.Material) => {
        (x as THREE.SpriteMaterial).map?.dispose?.();
        const u = (x as THREE.ShaderMaterial).uniforms;
        if (u) for (const k of Object.keys(u)) { const v = u[k].value as { isTexture?: boolean; dispose?: () => void } | null; if (v && v.isTexture) v.dispose?.(); }
        x.dispose();
      };
      if (Array.isArray(mat)) mat.forEach(kill); else if (mat) kill(mat);
    });
    this.composer?.passes.forEach((p) => (p as unknown as { dispose?: () => void }).dispose?.());
    this.composer?.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();   // hands the WebGL memory back to the GPU process right away
    this.renderer.domElement.remove();
    this.labelWrap.remove();
    this.pillWrap.remove();
    this.tip.remove();
    this.container.querySelector(".mb-3d-vignette")?.remove();
  }

  // ================================================================== colours and visibility

  private applyColors() {
    const { data } = this;
    const gcol = data.groups.map((_, g) => new THREE.Color(this.groupColor(g)));
    const pal = (PALETTES[this.opt.palette] || PALETTES.aurora).map((h) => new THREE.Color(h));
    const gold = new THREE.Color(GOLD);
    const c = new THREE.Color(), c2 = new THREE.Color();
    const span = Math.max(1, this.tMax - this.tMin);
    data.nodes.forEach((nd, i) => {
      const sun = this.opt.layout === "solar" && this.sunMask[i] === 1;
      if (sun) c.copy(gold);
      else if (this.opt.colorBy === "age") {
        const t = (nd.mtime - this.tMin) / span;
        // oldest to newest runs through three colours of the theme
        const a = pal[0], b = pal[2 % pal.length], d = pal[3 % pal.length];
        if (t < 0.5) c.copy(a).lerp(b, t * 2); else c.copy(b).lerp(d, (t - 0.5) * 2);
      } else if (this.opt.colorBy === "links") {
        const k = Math.min(1, Math.sqrt(nd.deg) / 10);
        c.copy(pal[1 % pal.length]).lerp(c2.copy(pal[0]), k).lerp(c2.set(1, 1, 1), k * 0.35);
      } else c.copy(gcol[nd.group] || gcol[0]);
      if (this.opt.layout === "blackhole" && this.targets && !sun) {
        const x = this.targets[i * 3], y = this.targets[i * 3 + 1], z = this.targets[i * 3 + 2];
        const rad = Math.hypot(x, z), jet = Math.abs(y) > 55 && rad < 45;
        const heat = new THREE.Color();
        if (jet) heat.set("#bfe3ff");
        else {
          const k = Math.max(0, Math.min(1, (rad - 84) / 300));
          if (k < 0.12) heat.set("#fff3dc").lerp(new THREE.Color("#ffc46a"), k / 0.12);
          else if (k < 0.5) heat.set("#ffc46a").lerp(new THREE.Color("#ff7a2a"), (k - 0.12) / 0.38);
          else heat.set("#ff7a2a").lerp(new THREE.Color("#8a2a12"), (k - 0.5) / 0.5);
        }
        c.lerp(heat, 0.78);
      }
      const j = this.seeds[i];
      c.offsetHSL((j - 0.5) * 0.05, 0, (((j * 7.31) % 1) - 0.5) * 0.14);
      this.colors[i * 3] = c.r; this.colors[i * 3 + 1] = c.g; this.colors[i * 3 + 2] = c.b;
    });
    // the first call comes before the geometry exists
    if (this.pointsGeo) (this.pointsGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
  }

  private hiddenByTime(i: number) { return this.data.nodes[i].mtime > this.timeCut; }

  /** Recomputes brightness for nodes and links from the filters and the focused or hovered note. */
  private applyVisibility() {
    const { n, data } = this;
    const f = this.sticky >= 0 ? this.sticky : this.hover;
    let inF: Uint8Array | null = null;
    if (f >= 0) { inF = new Uint8Array(n); inF[f] = 1; for (const j of data.adj[f]) inF[j] = 1; }
    for (let i = 0; i < n; i++) {
      let a = 0.8;
      if (this.groupFilter >= 0 && data.nodes[i].group !== this.groupFilter) a = DIM;
      if (inF && !inF[i]) a = Math.min(a, DIM);
      else if (inF) a = 1;
      if (this.hiddenByTime(i)) a = 0;
      this.alphas[i] = a;
      const sunBoost = this.opt.layout === "solar" && this.sunMask[i] === 1 ? 1.45 : 1;
      this.sizes[i] = this.baseSize[i] * sunBoost * (i === f ? 1.9 : inF && inF[i] ? 1.3 : 1);
    }
    this.updateLineColors(inF, f);
    (this.pointsGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.pointsGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateLineColors(inF: Uint8Array | null, f: number) {
    const { data } = this;
    const L = this.opt.links;
    for (let e = 0; e < data.edges.length; e++) {
      const [a, b] = data.edges[e];
      const o = e * 6;
      if (L <= 0.001 || this.alphas[a] === 0 || this.alphas[b] === 0) { for (let c = 0; c < 6; c++) this.lineCol[o + c] = 0; continue; }
      const dx = this.pos[a * 3] - this.pos[b * 3], dy = this.pos[a * 3 + 1] - this.pos[b * 3 + 1], dz = this.pos[a * 3 + 2] - this.pos[b * 3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const lenF = Math.max(this.opt.layout === "blackhole" ? 0.012 : 0.16, 1 / (1 + (len / this.lenScale) * (len / this.lenScale)));
      let k = (this.opt.layout === "blackhole" ? 0.02 : this.opt.layout === "galaxy" ? 0.035 : this.opt.layout === "brain" ? 0.05 : 0.12) * lenF * L;
      if (this.groupFilter >= 0) k = data.nodes[a].group === this.groupFilter && data.nodes[b].group === this.groupFilter ? 0.18 * lenF * L : 0.012;
      if (inF) k = a === f || b === f ? 0.95 * Math.min(1.4, L) : inF[a] && inF[b] ? 0.24 * L : 0.008;
      for (let c = 0; c < 3; c++) {
        const v = (this.colors[a * 3 + c] + this.colors[b * 3 + c]) * 0.5 * k;
        this.lineCol[o + c] = v; this.lineCol[o + 3 + c] = v;
      }
    }
    (this.lineGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  // ================================================================== layouts

  private frameFor(kind: LayoutKind): Frame {
    switch (kind) {
      case "blackhole": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.1, 0.3, 1), dist: 1150 };
      case "galaxy": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.05, 0.85, 1), dist: 820 };
      case "solar": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0, 0.62, 1), dist: 1000 };
      case "brain": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(1, 0.28, 0.55), dist: 470 };
      case "human": return { target: new THREE.Vector3(0, 28, 0), dir: new THREE.Vector3(0.15, 0.08, 1), dist: 690 };
      case "helix": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(1, 0.1, 0.9), dist: 820 };
      case "globe": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.2, 0.3, 1), dist: 640 };
      case "tree": return { target: new THREE.Vector3(0, -30, 0), dir: new THREE.Vector3(0.5, 0.15, 1), dist: 820 };
      case "mountains": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.1, 0.55, 1), dist: 760 };
      case "rings": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.1, 0.8, 0.6), dist: 640 };
      case "timeline": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0, 0.12, 1), dist: 760 };
      case "orbs": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.2, 0.55, 1), dist: 980 };
      case "blocks": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.3, 0.5, 1), dist: 980 };
      case "year": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.1, 0.35, 1), dist: 700 };
      case "radial": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0, 0.9, 0.5), dist: 760 };
      default: return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0, 0.4, 1), dist: 640 };
    }
  }

  private flyToFrame(f: Frame, instant: boolean) {
    const sp = this.opt.spread;
    const tgt = f.target.clone().multiplyScalar(sp);
    const tp = tgt.clone().add(f.dir.clone().normalize().multiplyScalar(f.dist * sp));
    if (instant) { this.camera.position.copy(tp); this.controls.target.copy(tgt); this.fly = null; return; }
    this.fly = { t0: performance.now(), fp: this.camera.position.clone(), tp, ft: this.controls.target.clone(), tt: tgt };
    this.controls.autoRotate = false;
  }

  private buildTargets(kind: LayoutKind) {
    const { n } = this;
    this.hole.visible = kind === "blackhole";
    this.nebula.visible = kind !== "blackhole";
    this.renderer.setClearColor(kind === "blackhole" ? 0x000000 : (BrainScene.BG[this.opt.palette] ?? 0x02030a), 1);
    if (kind === "clusters") { this.targets = this.forcePos ? this.forcePos : this.startPos; return; }
    const t = new Float32Array(n * 3);
    this.hole.visible = kind === "blackhole";
    if (kind === "blackhole") this.fillBlackHole(t);
    else if (kind === "galaxy") this.fillGalaxy(t);
    else if (kind === "solar") this.fillSolar(t);
    else if (kind === "brain") this.fillBrain(t);
    else if (kind === "human") this.fillHuman(t);
    else if (kind === "timeline") this.fillTimeline(t);
    else if (kind === "helix") this.fillHelix(t);
    else if (kind === "globe") this.fillGlobe(t);
    else if (kind === "tree") this.fillTree(t);
    else if (kind === "mountains") this.fillMountains(t);
    else if (kind === "rings") this.fillRings(t);
    else if (kind === "orbs") this.fillOrbs(t, false);
    else if (kind === "blocks") this.fillOrbs(t, true);
    else if (kind === "year") this.fillYear(t);
    else this.fillRadial(t);
    this.targets = t;
  }


  /** Notes as matter around a black hole: a thin tilted accretion disc (hubs fall inward), a photon ring, two jets, a faint halo. */
  private fillBlackHole(t: Float32Array) {
    const { data } = this;
    const rnd = mulberry32(21), gauss = this.gaussFn(rnd);
    const RIN = 170, ROUT = 520, ARMS = 4;
    data.nodes.forEach((nd, i) => {
      const hub = Math.min(1, Math.sqrt(nd.deg) / 12);
      const u = rnd();
      let x: number, y: number, z: number;
      if (u < 0.05) {
        const a = rnd() * Math.PI * 2, r = RIN - 8 + gauss() * 1.6;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = gauss() * 1.4;
      } else if (u < 0.12) {
        const sgn = rnd() < 0.5 ? -1 : 1, hgt = 150 + Math.pow(rnd(), 0.75) * 340, sp = 8 + hgt * 0.05;
        const a = rnd() * Math.PI * 2, rr = Math.abs(gauss()) * sp;
        x = Math.cos(a) * rr; z = Math.sin(a) * rr; y = sgn * hgt;
      } else if (u < 0.17) {
        const th = rnd() * Math.PI * 2, uu = rnd() * 2 - 1, s2 = Math.sqrt(1 - uu * uu), r = 560 + rnd() * 170;
        x = Math.cos(th) * s2 * r; y = uu * r * 0.7; z = Math.sin(th) * s2 * r;
      } else {
        let r = RIN + (ROUT - RIN) * Math.pow(rnd(), 1.55);
        r = RIN + (r - RIN) * (1 - 0.62 * hub);
        const arm = nd.group % ARMS;
        const ang = (arm * Math.PI * 2) / ARMS + 2.7 * Math.log(r / RIN + 0.6) + gauss() * (0.16 + 0.1 * (r / ROUT));
        x = Math.cos(ang) * r; z = Math.sin(ang) * r;
        y = gauss() * (2.5 + r * 0.042) * (1 - 0.35 * hub) + Math.sin(ang * 2) * r * 0.018;
      }
      t[i * 3] = x; t[i * 3 + 1] = y; t[i * 3 + 2] = z;
    });
  }

  private holeTex(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 512): THREE.CanvasTexture {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const g = c.getContext("2d")!; draw(g, size);
    const tex = new THREE.CanvasTexture(c); tex.premultiplyAlpha = true; tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  /** The event horizon, lensed light over and under it, a hot accretion disc (its far side hidden by the hole) and a photon ring. */
  private buildHole() {
    while (this.hole.children.length) {
      const c = this.hole.children[0] as THREE.Mesh | THREE.Sprite;
      this.hole.remove(c);
      const m = c.material as THREE.Material & { map?: THREE.Texture | null; uniforms?: Record<string, { value: unknown }> };
      m.map?.dispose(); (m.uniforms?.map?.value as THREE.Texture | undefined)?.dispose(); m.dispose(); (c as THREE.Mesh).geometry?.dispose();
    }
    // accretion disc: white-hot inside, orange, deep red outside, streaky, one side brighter (relativistic beaming)
    const discTex = this.holeTex((g, s) => {
      const h = s / 2;
      const gr = g.createRadialGradient(h, h, 0, h, h, h);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.165, "rgba(0,0,0,0)");
      gr.addColorStop(0.19, "rgba(255,246,225,1)"); gr.addColorStop(0.24, "rgba(255,196,110,0.95)");
      gr.addColorStop(0.34, "rgba(255,132,50,0.62)"); gr.addColorStop(0.5, "rgba(190,64,24,0.3)");
      gr.addColorStop(0.72, "rgba(110,30,14,0.1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = "source-atop";
      const rnd = mulberry32(5);
      for (let i = 0; i < 90; i++) {   // fine streaks along the orbit
        const r = h * (0.2 + rnd() * 0.62), a0 = rnd() * 6.283, len = 0.25 + rnd() * 0.9;
        g.strokeStyle = rnd() < 0.5 ? "rgba(255,255,235,0.18)" : "rgba(40,10,4,0.22)"; g.lineWidth = 0.6 + rnd() * 2.2;
        g.beginPath(); g.arc(h, h, r, a0, a0 + len); g.stroke();
      }
      g.globalCompositeOperation = "destination-in";   // Doppler: one side of the disc brighter
      const cg = (g as CanvasRenderingContext2D & { createConicGradient(a: number, x: number, y: number): CanvasGradient }).createConicGradient(0.6, h, h);
      cg.addColorStop(0, "rgba(0,0,0,1)"); cg.addColorStop(0.25, "rgba(0,0,0,0.55)"); cg.addColorStop(0.5, "rgba(0,0,0,0.3)"); cg.addColorStop(0.75, "rgba(0,0,0,0.6)"); cg.addColorStop(1, "rgba(0,0,0,1)");
      g.fillStyle = cg; g.fillRect(0, 0, s, s);
    }, 1024);
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.ShaderMaterial({
      uniforms: { map: { value: discTex }, uHoleC: this.holeU.c, uHoleR: this.holeU.r, uGain: { value: 1.0 } },
      vertexShader: "varying vec2 vUv; varying vec3 vMv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vMv = mv.xyz; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform sampler2D map; uniform vec3 uHoleC; uniform float uHoleR; uniform float uGain; varying vec2 vUv; varying vec3 vMv; void main(){ if (vMv.z < uHoleC.z - 1.0 && length(vMv.xy - uHoleC.xy) < uHoleR) discard; vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rgb * uGain, 1.0); }",
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...SCREEN,
    }));
    disc.rotation.x = -Math.PI / 2; disc.renderOrder = -2;
    // the event horizon: pure black
    const horizonTex = this.holeTex((g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(0.94, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); g.fill();
    }, 256);
    const horizon = new THREE.Sprite(new THREE.SpriteMaterial({ map: horizonTex, transparent: true, depthWrite: false, depthTest: false }));
    horizon.scale.set(300, 300, 1); horizon.renderOrder = -3;
    // gravitational lensing: the far side of the disc bent over the top and under the bottom of the hole
    const lensTex = this.holeTex((g, s) => {
      const h = s / 2;
      g.translate(h, h);
      for (const [rad, w, a, col] of [[0.34, 16, 0.95, "255,240,205"], [0.34, 46, 0.34, "255,150,60"], [0.39, 70, 0.16, "255,110,40"]] as [number, number, number, string][]) {
        g.save();
        g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = w * (s / 1024);
        g.beginPath(); g.arc(0, 0, rad * s, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = "destination-in";   // bright at the top and bottom, fading toward the sides
      const mg = g.createLinearGradient(0, 0, 0, s);
      mg.addColorStop(0, "rgba(0,0,0,1)"); mg.addColorStop(0.3, "rgba(0,0,0,0.55)"); mg.addColorStop(0.5, "rgba(0,0,0,0.12)"); mg.addColorStop(0.7, "rgba(0,0,0,0.55)"); mg.addColorStop(1, "rgba(0,0,0,1)");
      g.fillStyle = mg; g.fillRect(0, 0, s, s);
    }, 1024);
    const lens = new THREE.Sprite(new THREE.SpriteMaterial({ map: lensTex, transparent: true, depthWrite: false, depthTest: false, ...SCREEN, color: new THREE.Color().setScalar(1.0) }));
    lens.scale.set(575, 575, 1); lens.renderOrder = 1;
    // the photon ring hugging the horizon
    const ringTex = this.holeTex((g, s) => {
      const h = s / 2, gr = g.createRadialGradient(h, h, 0, h, h, h);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.43, "rgba(0,0,0,0)"); gr.addColorStop(0.46, "rgba(255,236,200,0.55)");
      gr.addColorStop(0.475, "rgba(255,252,240,1)"); gr.addColorStop(0.5, "rgba(255,200,120,0.6)"); gr.addColorStop(0.58, "rgba(255,130,50,0.16)"); gr.addColorStop(0.8, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }, 1024);
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, transparent: true, depthWrite: false, depthTest: false, ...SCREEN, color: new THREE.Color().setScalar(1.0) }));
    ring.scale.set(666, 666, 1); ring.renderOrder = 2;
    this.hole.add(disc, horizon, lens, ring);
    this.holeHorizon = horizon;
  }

  private gaussFn(rnd: () => number) { return () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7; }

  /** The Milky Way: a bright central bar and bulge, two major and two minor logarithmic spiral arms, a thin disc. Nothing floats outside it. */
  private fillGalaxy(t: Float32Array) {
    const { data } = this;
    const rnd = mulberry32(11), gauss = this.gaussFn(rnd);
    const R = 380, R0 = 34, K = 3.7, BAR = 0.5;
    const ARM_W = [0.4, 0.1, 0.4, 0.1];
    data.nodes.forEach((nd, i) => {
      const hub = Math.min(1, Math.sqrt(nd.deg) / 14);
      let x: number, y: number, z: number;
      const k = rnd();
      if (k < 0.14) {           // the bulge and bar: a dense elongated glow in the middle
        const bx = gauss() * 62, bz = gauss() * 20;
        x = bx * Math.cos(BAR) - bz * Math.sin(BAR); z = bx * Math.sin(BAR) + bz * Math.cos(BAR);
        y = gauss() * 14 * (1 - Math.min(1, Math.hypot(x, z) / 140));
      } else if (k < 0.95) {    // the arms
        let u = rnd(), arm = 0;
        for (let a = 0; a < 4; a++) { if (u < ARM_W[a]) { arm = a; break; } u -= ARM_W[a]; }
        const r = Math.min(R, R0 + (R - R0) * Math.pow(rnd(), 0.9)) * (1 - 0.15 * hub);
        const spread = 0.06 + 0.09 * (r / R);
        const ang = (arm * Math.PI) / 2 + BAR + K * Math.log(r / R0 + 0.35) + gauss() * spread;
        x = Math.cos(ang) * r; z = Math.sin(ang) * r; y = gauss() * (2 + 7 * Math.exp(-r / 150));
      } else {                  // faint field stars between the arms, still inside the disc
        const r = R * Math.sqrt(rnd()) * 0.92, th = rnd() * Math.PI * 2;
        x = Math.cos(th) * r; z = Math.sin(th) * r; y = gauss() * (2 + 6 * Math.exp(-r / 150));
      }
      t[i * 3] = x; t[i * 3 + 1] = y; t[i * 3 + 2] = z;
    });
  }

  private fillSolar(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(21);
    this.sunMask.fill(0);
    const order = data.nodes.map((_, i) => i).sort((a, b) => data.nodes[b].deg - data.nodes[a].deg);
    const sunN = Math.max(12, Math.round(n * 0.012));
    for (let k = 0; k < sunN; k++) this.sunMask[order[k]] = 1;
    const has = new Set<number>();
    for (let i = 0; i < n; i++) if (!this.sunMask[i]) has.add(data.nodes[i].group);
    this.planets = [];
    this.planetOf.fill(-1);
    [...has].sort((a, b) => a - b).forEach((g, p) => {
      const cnt = data.groups[g]?.count || 1;
      const R = 125 + 60 * p;
      this.planets.push({ g, R, rho: 9 + Math.cbrt(cnt) * 3.4, w: 0.2 / Math.pow(R / 125, 1.5), a0: p * 2.399963, tilt: (rnd() - 0.5) * 0.35 });
    });
    const planetOfGroup = new Map<number, number>();
    this.planets.forEach((pl, p) => planetOfGroup.set(pl.g, p));
    this.buildRings();
    const sunR = 22 + Math.cbrt(sunN) * 5;
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i];
      const sun = this.sunMask[i] === 1;
      const pl = sun ? -1 : planetOfGroup.get(nd.group) ?? -1;
      this.planetOf[i] = pl;
      const rho = sun ? sunR : this.planets[pl]?.rho ?? 20;
      const hub = Math.min(1, Math.sqrt(nd.deg) / 12);
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const rr = rho * (sun ? 0.18 + 0.82 * Math.cbrt(rnd()) : 0.62 + 0.38 * Math.cbrt(rnd())) * (1 - (sun ? 0.45 : 0.25) * hub);
      t[i * 3] = Math.cos(th) * s * rr; t[i * 3 + 1] = u * rr; t[i * 3 + 2] = Math.sin(th) * s * rr;
    }
  }

  private buildRings() {
    while (this.rings.children.length) {
      const c = this.rings.children[0] as THREE.LineLoop | THREE.Sprite;
      this.rings.remove(c);
      if (c instanceof THREE.LineLoop) c.geometry.dispose();
      const mm = c.material as THREE.Material & { map?: THREE.Texture | null }; mm.map?.dispose(); mm.dispose();
    }
    this.planets.forEach((pl) => {
      const seg = 160, pts = new Float32Array(seg * 3);
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        pts[k * 3] = Math.cos(a) * pl.R; pts[k * 3 + 1] = Math.sin(a) * pl.R * pl.tilt; pts[k * 3 + 2] = Math.sin(a) * pl.R;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      this.rings.add(new THREE.LineLoop(g, new THREE.LineBasicMaterial({
        color: new THREE.Color(this.groupColor(pl.g)), transparent: true, opacity: 0.22, depthWrite: false, depthTest: false, ...SCREEN,
      })));
    });
    // glowing sun and planets
    this.planetGlow = [];
    const soft = this.holeTex((g, sz) => {
      const gr = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
      gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(0.18, "rgba(255,255,255,0.55)"); gr.addColorStop(0.45, "rgba(255,255,255,0.14)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
    }, 256);
    this.planets.forEach((pl) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: new THREE.Color(this.groupColor(pl.g)).multiplyScalar(0.5), transparent: true, depthWrite: false, depthTest: false, ...SCREEN }));
      sp.scale.setScalar(pl.rho * 4.6); sp.renderOrder = -1; this.rings.add(sp); this.planetGlow.push(sp);
    });
    const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: new THREE.Color("#ffb347").multiplyScalar(0.8), transparent: true, depthWrite: false, depthTest: false, ...SCREEN }));
    corona.scale.setScalar(520); corona.renderOrder = -1;
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: new THREE.Color("#fff2c8"), transparent: true, depthWrite: false, depthTest: false, ...SCREEN }));
    core.scale.setScalar(150); core.renderOrder = -1;
    this.rings.add(corona, core);
  }

  private solarCenter(p: number, out: THREE.Vector3) {
    if (p < 0) return out.set(0, 0, 0);
    const pl = this.planets[p];
    const a = pl.a0 + this.solarT * pl.w;
    return out.set(Math.cos(a) * pl.R, Math.sin(a) * pl.R * pl.tilt, Math.sin(a) * pl.R);
  }

  private fillBrain(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(33), gauss = this.gaussFn(rnd);
    const G = data.groups.length;
    const ax = 100, ay = 86, az = 132;
    const cortexN = G >= 6 ? G - 3 : G;
    const w = data.groups.map((g) => Math.sqrt(g.count) + 1.5);
    let wsum = 0;
    for (let g = 0; g < cortexN; g++) wsum += w[g];
    const span = Math.PI * 2 * 0.97;
    const start: number[] = [], width: number[] = [];
    let acc = -Math.PI * 0.2;
    for (let g = 0; g < cortexN; g++) { start.push(acc); width.push((w[g] / wsum) * span); acc += (w[g] / wsum) * span; }

    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i], g = nd.group;
      let x: number, y: number, z: number;
      if (g < cortexN) {
        const beta = start[g] + rnd() * width[g];
        const alpha = 0.07 + (Math.PI / 2 - 0.12) * Math.pow(rnd(), 0.85);
        const s = rnd() < 0.5 ? -1 : 1;
        const shell = 0.8 + 0.2 * Math.pow(rnd(), 0.3);
        const folds = 1 + 0.065 * Math.sin(9 * beta + 4 * alpha) * Math.sin(5 * alpha + s * 1.3) + 0.04 * Math.sin(13 * beta - 6 * alpha) + 0.03 * Math.sin(21 * alpha + 3 * beta);
        const r = shell * folds;
        x = ax * Math.sin(alpha) * s * r + s * 7;
        y = ay * Math.cos(alpha) * Math.sin(beta) * r;
        z = az * Math.cos(alpha) * Math.cos(beta) * r;
        if (y < -0.45 * ay) y = -0.45 * ay + rnd() * 8;
      } else if (G >= 6 && g === G - 3) {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s2 = Math.sqrt(1 - u * u), r = Math.cbrt(rnd());
        x = Math.cos(th) * s2 * 50 * r; y = -66 + u * 27 * r; z = -102 + Math.sin(th) * s2 * 33 * r;
        y += Math.sin(x * 0.45) * 3;
      } else if (G >= 6 && g === G - 2) {
        const v = rnd(), th = rnd() * Math.PI * 2, rr = 9 * Math.sqrt(rnd());
        x = Math.cos(th) * rr; y = -44 - v * 104; z = -30 - v * 8 + Math.sin(th) * rr;
      } else {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s2 = Math.sqrt(1 - u * u), r = 30 * Math.cbrt(rnd());
        x = Math.cos(th) * s2 * r; y = u * r * 0.8; z = 6 + Math.sin(th) * s2 * r;
      }
      t[i * 3] = x + gauss() * 1.2; t[i * 3 + 1] = y + gauss() * 1.2; t[i * 3 + 2] = z + gauss() * 1.2;
    }
  }

  /** Anatomical form: heart, arteries and veins branching into capillaries down to the hands and feet, and a folded brain in the head. Big notes form the trunks, small ones the fine branches. */
  private fillHuman(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(5), gauss = this.gaussFn(rnd);
    type V = [number, number, number];
    const P: { p: V; w: number }[] = [];
    const mir = (a: V[]): V[] => a.map((v) => [-v[0], v[1], v[2]] as V);
    const off = (a: V[], dx: number, dz: number): V[] => a.map((v) => [v[0] + dx, v[1], v[2] + dz] as V);
    const H: V = [-10, 62, 6], ARCH: V = [-4, 90, 0];
    const trunks: V[][] = [];
    const carotidL: V[] = [H, ARCH, [-9, 118, 2], [-15, 146, 4], [-13, 160, 6]];
    const armL: V[] = [ARCH, [-30, 102, 0], [-58, 94, 0], [-74, 54, 4], [-84, 14, 6], [-92, -14, 4]];
    const aorta: V[] = [H, [-2, 40, -6], [0, 4, -8], [0, -22, -6]];
    const legL: V[] = [[0, -22, -6], [-12, -34, -2], [-22, -58, 0], [-28, -104, 2], [-26, -152, 6]];
    for (const tr of [carotidL, mir(carotidL), armL, mir(armL), aorta, legL, mir(legL), off(carotidL, 6, -5), off(mir(carotidL), -6, -5), off(armL, 4, -5), off(mir(armL), -4, -5), off(legL, 5, -5), off(mir(legL), -5, -5), off(aorta, 6, -4)]) trunks.push(tr);
    const along = (tr: V[], step: number, f: (p: V, tan: V) => void) => {
      for (let i = 0; i < tr.length - 1; i++) {
        const a = tr[i], b = tr[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const tan: V = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
        for (let d = 0; d < len; d += step) { const k = d / len; f([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], tan); }
      }
    };
    // trunks
    const branchSeeds: { p: V; tan: V; gen: number; len: number }[] = [];
    for (const tr of trunks) {
      along(tr, 1.7, (p, tan) => {
        P.push({ p: [p[0] + gauss() * 0.5, p[1] + gauss() * 0.5, p[2] + gauss() * 0.5], w: 1 });
        if (rnd() < 0.085) branchSeeds.push({ p, tan, gen: 1, len: 24 + rnd() * 34 });
      });
    }
    // branching: curved side vessels, each can fork into thinner ones
    const cap = n * 0.78;
    const grow = (seed: { p: V; tan: V; gen: number; len: number }) => {
      if (P.length > cap || seed.gen > 4 || seed.len < 5) return;
      let dir: V = [gauss(), gauss(), gauss()];
      const dp = dir[0] * seed.tan[0] + dir[1] * seed.tan[1] + dir[2] * seed.tan[2];
      dir = [dir[0] - seed.tan[0] * dp * 0.6, dir[1] - seed.tan[1] * dp * 0.6, dir[2] - seed.tan[2] * dp * 0.6];
      const m = Math.hypot(dir[0], dir[1], dir[2]) || 1; dir = [dir[0] / m, dir[1] / m, dir[2] / m];
      let [x, y, z] = seed.p; const bend: V = [gauss() * 0.06, gauss() * 0.06, gauss() * 0.06];
      for (let d = 0; d < seed.len; d += 1.5) {
        dir = [dir[0] + bend[0], dir[1] + bend[1], dir[2] + bend[2]];
        const mm = Math.hypot(dir[0], dir[1], dir[2]) || 1; dir = [dir[0] / mm, dir[1] / mm, dir[2] / mm];
        x += dir[0] * 1.5; y += dir[1] * 1.5; z += dir[2] * 1.5;
        P.push({ p: [x, y, z], w: 0.82 - seed.gen * 0.18 });
        if (rnd() < 0.05) grow({ p: [x, y, z], tan: dir, gen: seed.gen + 1, len: seed.len * 0.62 });
      }
    };
    for (const sd of branchSeeds) grow(sd);
    // the heart: a dense knot of the biggest vessels
    for (let i = 0; i < Math.max(40, n * 0.02); i++) { const u = rnd() * Math.PI * 2, v = rnd() * 2 - 1, r = 9 * Math.cbrt(rnd()), s2 = Math.sqrt(1 - v * v); P.push({ p: [H[0] + Math.cos(u) * s2 * r, H[1] + v * r * 1.2, H[2] + Math.sin(u) * s2 * r], w: 1.2 }); }
    // the brain: folded ellipsoid shell in the head, with a central fissure and a cerebellum
    const nb = Math.round(n * 0.22);
    for (let i = 0; i < nb; i++) {
      const u = rnd() * Math.PI * 2, v = rnd() * 2 - 1, s2 = Math.sqrt(1 - v * v);
      const dx = Math.cos(u) * s2, dy = v, dz = Math.sin(u) * s2;
      const fold = 1 + 0.075 * Math.sin(dx * 11 + dy * 7) * Math.sin(dz * 9 - dy * 5) + 0.035 * Math.sin(dx * 23 + dz * 19);
      let x = dx * 27 * fold, y = 176 + dy * 22 * fold, z = dz * 31 * fold;
      if (Math.abs(x) < 3.2) x += (x >= 0 ? 1 : -1) * 3.2;
      const cere = dy < -0.55 && dz < -0.1;
      if (cere) { x *= 0.7; y = 162 + (y - 162) * 0.5; z = z * 0.8 - 6; }
      P.push({ p: [x, y, z], w: 0.62 + rnd() * 0.1 });
    }
    // sort: the most connected notes take the most important vessel points
    while (P.length < n) { const q = P[(rnd() * P.length) | 0]; P.push({ p: [q.p[0] + gauss() * 1.2, q.p[1] + gauss() * 1.2, q.p[2] + gauss() * 1.2], w: q.w * 0.9 }); }
    P.sort((a, b) => b.w + rnd() * 0.02 - (a.w + rnd() * 0.02));
    const order = data.nodes.map((nd, i) => [i, nd.deg + rnd() * 0.8] as [number, number]).sort((a, b) => b[1] - a[1]);
    order.forEach(([i], k) => {
      const q = P[Math.min(P.length - 1, Math.floor((k / n) * Math.min(P.length, n * 1.0)))];
      t[i * 3] = q.p[0]; t[i * 3 + 1] = q.p[1]; t[i * 3 + 2] = q.p[2];
    });
  }

  private fillTimeline(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(77), gauss = this.gaussFn(rnd);
    const G = data.groups.length;
    const span = Math.max(1, this.tMax - this.tMin);
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i];
      const x = ((nd.mtime - this.tMin) / span - 0.5) * 620;
      const lane = (nd.group - (G - 1) / 2) * 34;
      t[i * 3] = x + gauss() * 3;
      t[i * 3 + 1] = lane + gauss() * 8;
      t[i * 3 + 2] = gauss() * 16;
    }
  }

  /** One ring per cluster, rings nested around the middle. */
  private fillRadial(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(88), gauss = this.gaussFn(rnd);
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i];
      const R = 70 + 38 * nd.group;
      const a = rnd() * Math.PI * 2;
      const hub = Math.min(1, Math.sqrt(nd.deg) / 12);
      const rr = R + gauss() * 7 - hub * 10;
      t[i * 3] = Math.cos(a) * rr; t[i * 3 + 1] = gauss() * 4 + hub * 6; t[i * 3 + 2] = Math.sin(a) * rr;
    }
  }

  /** One globe (or cube) per cluster, packed around the biggest one. */
  private fillOrbs(t: Float32Array, cubes: boolean) {
    const { data, n } = this;
    const rnd = mulberry32(cubes ? 99 : 66);
    const G = data.groups.length;
    const rho = data.groups.map((g) => (cubes ? 12 : 16) + Math.cbrt(g.count) * (cubes ? 6.2 : 7.5));
    const cx = new Float32Array(G), cy = new Float32Array(G), cz = new Float32Array(G);
    const order = [...Array(G).keys()].sort((a, b) => rho[b] - rho[a]);
    let ring = 0, dist = 0, ringMax = rho[order[0]];
    let idx = 1;
    while (idx < G) {
      const slots = Math.max(5, 6 * (ring + 1));
      const members = order.slice(idx, idx + slots);
      const mx = Math.max(...members.map((g) => rho[g]));
      dist += ringMax + mx + 34;
      members.forEach((g, k) => {
        const a = (k / members.length) * Math.PI * 2 + ring * 0.6;
        cx[g] = Math.cos(a) * dist; cz[g] = Math.sin(a) * dist; cy[g] = (rnd() - 0.5) * 50;
      });
      ringMax = mx; idx += slots; ring++;
    }
    const snap = (v: number) => Math.round(v / 7) * 7;
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i], g = nd.group, R = rho[g];
      const hub = Math.min(1, Math.sqrt(nd.deg) / 12);
      const inner = 1 - 0.5 * hub;
      if (cubes) {
        const face = Math.floor(rnd() * 6), u = (rnd() * 2 - 1) * R, v = (rnd() * 2 - 1) * R;
        let x = R, y = u, z = v;
        if (face === 1) { x = -R; } else if (face === 2) { x = u; y = R; z = v; } else if (face === 3) { x = u; y = -R; z = v; } else if (face === 4) { x = u; y = v; z = R; } else if (face === 5) { x = u; y = v; z = -R; }
        t[i * 3] = cx[g] + snap(x * inner); t[i * 3 + 1] = cy[g] + snap(y * inner); t[i * 3 + 2] = cz[g] + snap(z * inner);
      } else {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s2 = Math.sqrt(1 - u * u);
        const r = R * (0.94 + 0.06 * rnd()) * inner;
        t[i * 3] = cx[g] + Math.cos(th) * s2 * r; t[i * 3 + 1] = cy[g] + u * r; t[i * 3 + 2] = cz[g] + Math.sin(th) * s2 * r;
      }
    }
  }

  /** A DNA double helix: newest notes on top, two strands, folders keep their colour. */
  private fillHelix(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(52), gauss = this.gaussFn(rnd);
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => data.nodes[a].mtime - data.nodes[b].mtime);
    const rank = new Float32Array(n); order.forEach((id, k) => { rank[id] = k / Math.max(1, n - 1); });
    for (let i = 0; i < n; i++) {
      const f = rank[i];
      const strand = i % 2;
      const a = f * Math.PI * 2 * 4 + strand * Math.PI;
      const r = 125 + gauss() * 7;
      t[i * 3] = Math.cos(a) * r; t[i * 3 + 1] = (f - 0.5) * 520 + gauss() * 4; t[i * 3 + 2] = Math.sin(a) * r;
    }
  }

  /** A globe: every folder is a continent on a sphere. */
  private fillGlobe(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(53), gauss = this.gaussFn(rnd);
    const G = Math.max(1, Math.min(12, data.groups.length));
    const dirs: THREE.Vector3[] = [];
    for (let g = 0; g < G; g++) { const y = 1 - (2 * (g + 0.5)) / G, rr = Math.sqrt(1 - y * y), th = g * 2.399963; dirs.push(new THREE.Vector3(Math.cos(th) * rr, y, Math.sin(th) * rr)); }
    const R = 190;
    for (let i = 0; i < n; i++) {
      const d = dirs[Math.min(G - 1, data.nodes[i].group)].clone();
      d.x += gauss() * 0.3; d.y += gauss() * 0.3; d.z += gauss() * 0.3; d.normalize().multiplyScalar(R * (1 + gauss() * 0.012));
      t[i * 3] = d.x; t[i * 3 + 1] = d.y; t[i * 3 + 2] = d.z;
    }
  }

  /** A spiral: height is time, the angle goes round the year, clusters sit at different distances. */
  private fillYear(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(44), gauss = this.gaussFn(rnd);
    const span = Math.max(1, this.tMax - this.tMin);
    const turns = Math.max(3, span / (86400000 * 365));
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i];
      const f = (nd.mtime - this.tMin) / span;
      const a = f * Math.PI * 2 * turns;
      const r = 80 + nd.group * 15 + gauss() * 5;
      t[i * 3] = Math.cos(a) * r; t[i * 3 + 1] = (f - 0.5) * 380 + gauss() * 3; t[i * 3 + 2] = Math.sin(a) * r;
    }
  }

  /** A tree: every folder is a branch, newest growth at the tips. */
  private fillTree(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(61), gauss = this.gaussFn(rnd), G = Math.max(1, data.groups.length);
    for (let i = 0; i < n; i++) {
      const g = Math.min(G - 1, data.nodes[i].group);
      if (rnd() < 0.1) { t[i * 3] = gauss() * 5; t[i * 3 + 1] = -240 + rnd() * 230; t[i * 3 + 2] = gauss() * 5; continue; }
      const a = g * 2.399963, base = -170 + (g / G) * 190, u = Math.pow(rnd(), 0.8), len = 120 + (1 - g / G) * 90, r = u * len;
      const leaf = u > 0.6 ? 18 : 6;
      t[i * 3] = Math.cos(a) * r + gauss() * leaf; t[i * 3 + 1] = base + u * 110 + Math.sin(u * Math.PI) * 24 + gauss() * leaf; t[i * 3 + 2] = Math.sin(a) * r + gauss() * leaf;
    }
  }

  /** Mountains: one ridge per folder, higher where a note has more links. */
  private fillMountains(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(62), gauss = this.gaussFn(rnd), G = Math.max(1, Math.min(14, data.groups.length));
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i], g = Math.min(G - 1, nd.group), x = (rnd() - 0.5) * 620;
      const h = (Math.sin(x * 0.012 + g * 1.7) * 0.5 + Math.sin(x * 0.031 + g) * 0.22 + 0.75) * 150 + Math.min(70, nd.deg * 4);
      t[i * 3] = x; t[i * 3 + 1] = h - 110 + gauss() * 4; t[i * 3 + 2] = (g - G / 2) * 46 + gauss() * 6;
    }
  }

  /** Year rings: one ring per year, the oldest in the middle. */
  private fillRings(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(63), gauss = this.gaussFn(rnd), span = Math.max(1, this.tMax - this.tMin), R = Math.max(4, Math.min(14, Math.round(span / (86400000 * 365)) + 1));
    for (let i = 0; i < n; i++) {
      const f = (data.nodes[i].mtime - this.tMin) / span, k = Math.min(R - 1, Math.floor(f * R)), a = (f * R - k) * Math.PI * 2 + gauss() * 0.04, d = 50 + k * 32 + gauss() * 3;
      t[i * 3] = Math.cos(a) * d; t[i * 3 + 1] = gauss() * 3; t[i * 3 + 2] = Math.sin(a) * d;
    }
  }

  // ---- a floor grid under the shape ----
  private gridObj: THREE.Object3D | null = null;
  setGrid(kind: GridKind) {
    this.opt.grid = kind;
    if (this.gridObj) { this.world.remove(this.gridObj); this.gridObj.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); }); this.gridObj = null; }
    if (kind === "none") return;
    const col = new THREE.Color(this.groupColor(0));
    let g: THREE.Object3D;
    if (kind === "dots") {
      const pts: number[] = []; for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) pts.push(x * 36, 0, z * 36);
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      g = new THREE.Points(geo, new THREE.PointsMaterial({ color: col, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.45, depthWrite: false }));
    } else {
      const h = kind === "grid" ? new THREE.GridHelper(1440, 40, col, col) : new THREE.PolarGridHelper(720, 12, 16, 96, col, col);
      const m = h.material as THREE.LineBasicMaterial; m.transparent = true; m.opacity = 0.22; m.depthWrite = false; g = h;
    }
    g.position.y = -230; this.gridObj = g; this.world.add(g);
  }

  private buildGalaxyRings() {
    return; // rings removed: the arms carry the shape
    while (this.rings.children.length) {
      const c = this.rings.children[0] as THREE.LineLoop | THREE.Sprite;
      this.rings.remove(c);
      if (c instanceof THREE.LineLoop) c.geometry.dispose();
      const mm = c.material as THREE.Material & { map?: THREE.Texture | null }; mm.map?.dispose(); mm.dispose();
    }
    const col = new THREE.Color(this.groupColor(0));
    for (let k = 1; k <= 5; k++) {
      const R = 70 + k * 62, seg = 180, pts = new Float32Array(seg * 3);
      const tilt = 0.1 * k, a0 = k * 0.7;
      for (let q = 0; q < seg; q++) {
        const a = (q / seg) * Math.PI * 2;
        const x = Math.cos(a) * R, z = Math.sin(a) * R * (0.78 + 0.03 * k);
        pts[q * 3] = x * Math.cos(a0) - z * Math.sin(a0); pts[q * 3 + 1] = Math.sin(a * 2 + k) * 6 * tilt; pts[q * 3 + 2] = x * Math.sin(a0) + z * Math.cos(a0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      this.rings.add(new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.2, depthWrite: false, depthTest: false, ...SCREEN })));
    }
  }

  // ================================================================== backdrop

  private static BG: Record<string, number> = {
    aurora: 0x02090d, ember: 0x0d0403, ice: 0x020a18, synthwave: 0x0a0215, classic: 0x02030a, vascular: 0x0b0307, mono: 0x040404,
  };

  private applyTheme() {
    this.renderer.setClearColor(this.opt.layout === "blackhole" ? 0x000000 : (BrainScene.BG[this.opt.palette] ?? 0x02030a), 1);
    while (this.nebula.children.length) {
      const c = this.nebula.children[0] as THREE.Sprite;
      this.nebula.remove(c); c.material.map?.dispose(); c.material.dispose();
    }
    this.buildNebula(mulberry32(7));
    this.buildHole();
  }

  private buildNebula(rnd: () => number) {
    const mkTex = (hex: string) => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      if (g) {
        const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
        grad.addColorStop(0, hex + "cc"); grad.addColorStop(0.35, hex + "55"); grad.addColorStop(1, hex + "00");
        g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.premultiplyAlpha = true; // so the soft edge fades to black with screen blending
      return tex;
    };
    const cols = (PALETTES[this.opt.palette] || PALETTES.aurora).slice(0, 6).map((h) => "#" + new THREE.Color(h).multiplyScalar(this.opt.palette === "mono" ? 0.55 : 0.8).getHexString());
    for (let k = 0; k < 9; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: mkTex(cols[k % cols.length]), transparent: true, color: new THREE.Color().setScalar(0.1 + rnd() * 0.09), depthWrite: false, depthTest: false, ...SCREEN,
      }));
      const th = rnd() * Math.PI * 2, u = rnd() * 1.2 - 0.6, rr = 1200 + rnd() * 700;
      sp.position.set(Math.cos(th) * rr, u * rr * 0.6, Math.sin(th) * rr);
      const sc = 900 + rnd() * 900;
      sp.scale.set(sc, sc, 1);
      this.nebula.add(sp);
    }
  }

  // ================================================================== pulses

  private respawn(k: number, rnd: () => number, first = false) {
    const { data } = this;
    let a = -1, b = -1;
    const f = this.sticky >= 0 ? this.sticky : this.hover;
    for (let tries = 0; tries < 6; tries++) {
      if (f >= 0 && data.adj[f].length) {
        a = f; b = data.adj[f][Math.floor(rnd() * data.adj[f].length)];
        if (rnd() < 0.5) { const s = a; a = b; b = s; }
        break;
      }
      if (!data.edges.length) break;
      const e = data.edges[Math.floor(rnd() * data.edges.length)];
      a = e[0]; b = e[1];
      if (rnd() < 0.5) { const s = a; a = b; b = s; }
      if (this.alphas[a] > 0.5 && this.alphas[b] > 0.5) break;
    }
    this.pFrom[k] = a; this.pTo[k] = b;
    this.pT[k] = first ? rnd() : 0;
    this.pSpd[k] = 0.18 + rnd() * 0.32;
  }

  private updatePulses(dt: number) {
    const rnd = Math.random;
    for (let k = 0; k < this.P; k++) {
      let a = this.pFrom[k], b = this.pTo[k];
      if (a < 0 || b < 0) { this.pAlpha[k] = 0; if (this.data.edges.length) this.respawn(k, rnd); continue; }
      this.pT[k] += this.pSpd[k] * dt * this.opt.speed;
      if (this.pT[k] >= 1) { this.respawn(k, rnd); a = this.pFrom[k]; b = this.pTo[k]; if (a < 0) continue; }
      const t = this.pT[k], e = t * t * (3 - 2 * t);
      this.pPos[k * 3] = this.pos[a * 3] + (this.pos[b * 3] - this.pos[a * 3]) * e;
      this.pPos[k * 3 + 1] = this.pos[a * 3 + 1] + (this.pos[b * 3 + 1] - this.pos[a * 3 + 1]) * e;
      this.pPos[k * 3 + 2] = this.pos[a * 3 + 2] + (this.pos[b * 3 + 2] - this.pos[a * 3 + 2]) * e;
      for (let c = 0; c < 3; c++) this.pColor[k * 3 + c] = this.colors[a * 3 + c] * 0.55 + 0.45;
      this.pAlpha[k] = Math.sin(t * Math.PI) * Math.min(this.alphas[a], this.alphas[b]) * 1.1;
    }
    (this.pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.pGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.pGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  // ================================================================== internals

  private setSticky(i: number) {
    this.sticky = i;
    this.applyVisibility();
    this.flyTo(i);
    this.cb.focusChanged?.(this.data.nodes[i].path);
  }

  private setHover(i: number) {
    if (i === this.hover) return;
    this.hover = i;
    this.renderer.domElement.style.cursor = i >= 0 ? "pointer" : "grab";
    if (i < 0) this.tip.style.display = "none";
    this.applyVisibility();
  }

  private showTip(px: number, py: number) {
    if (this.hover < 0) { this.tip.style.display = "none"; return; }
    const nd = this.data.nodes[this.hover];
    const g = this.data.groups[nd.group];
    this.tip.replaceChildren();
    const t = document.createElement("div"); t.className = "mb-3d-tip-title"; t.textContent = nd.title;
    const p = document.createElement("div"); p.className = "mb-3d-tip-meta"; p.textContent = `${g ? g.name : ""}  ·  ${nd.deg} link${nd.deg === 1 ? "" : "s"}`;
    this.tip.append(t, p);
    this.tip.style.display = "block";
    const w = this.container.clientWidth;
    this.tip.style.left = Math.min(px + 14, w - 250) + "px";
    this.tip.style.top = py + 16 + "px";
  }

  private onResize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dbH = h * this.renderer.getPixelRatio();
    this.pointMat.uniforms.uScale.value = dbH / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private flyTo(i: number) {
    const sp = this.opt.spread;
    const target = new THREE.Vector3(this.pos[i * 3] * sp, this.pos[i * 3 + 1] * sp, this.pos[i * 3 + 2] * sp);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = Math.min(230, this.camera.position.distanceTo(this.controls.target));
    this.fly = {
      t0: performance.now(),
      fp: this.camera.position.clone(), tp: target.clone().add(dir.multiplyScalar(Math.max(90, dist))),
      ft: this.controls.target.clone(), tt: target,
    };
    this.controls.autoRotate = false;
  }

  private stepFly() {
    if (!this.fly) return;
    const k = Math.min(1, (performance.now() - this.fly.t0) / 1100);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    this.camera.position.lerpVectors(this.fly.fp, this.fly.tp, e);
    this.controls.target.lerpVectors(this.fly.ft, this.fly.tt, e);
    if (k >= 1) { this.fly = null; this.controls.autoRotate = this.opt.rotate; }
  }

  private stepLayout() {
    const { n, pos, vel, force, data } = this;
    force.fill(0);
    const CELL = 17, R2 = CELL * CELL, REP = 2.8;

    const grid = new Map<number, number[]>();
    const keyOf = (x: number, y: number, z: number) => (x + 2048) * 16777216 + (y + 2048) * 4096 + (z + 2048);
    const cx = new Int32Array(n), cy = new Int32Array(n), cz = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      cx[i] = Math.floor(pos[i * 3] / CELL); cy[i] = Math.floor(pos[i * 3 + 1] / CELL); cz[i] = Math.floor(pos[i * 3 + 2] / CELL);
      const k = keyOf(cx[i], cy[i], cz[i]);
      const l = grid.get(k);
      if (l) l.push(i); else grid.set(k, [i]);
    }
    for (let i = 0; i < n; i++) {
      const ix = pos[i * 3], iy = pos[i * 3 + 1], iz = pos[i * 3 + 2];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const l = grid.get(keyOf(cx[i] + dx, cy[i] + dy, cz[i] + dz));
        if (!l) continue;
        for (const j of l) {
          if (j <= i) continue;
          let ex = ix - pos[j * 3], ey = iy - pos[j * 3 + 1], ez = iz - pos[j * 3 + 2];
          let d2 = ex * ex + ey * ey + ez * ez;
          if (d2 >= R2) continue;
          if (d2 < 0.0001) { ex = 0.1; ey = 0.05; ez = 0.07; d2 = 0.0165; }
          const d = Math.sqrt(d2);
          const f = (REP * (1 - d / CELL)) / d;
          force[i * 3] += ex * f; force[i * 3 + 1] += ey * f; force[i * 3 + 2] += ez * f;
          force[j * 3] -= ex * f; force[j * 3 + 1] -= ey * f; force[j * 3 + 2] -= ez * f;
        }
      }
    }
    const REST = 11, K = 0.05;
    for (const [a, b] of data.edges) {
      const ex = pos[b * 3] - pos[a * 3], ey = pos[b * 3 + 1] - pos[a * 3 + 1], ez = pos[b * 3 + 2] - pos[a * 3 + 2];
      const d = Math.sqrt(ex * ex + ey * ey + ez * ez) || 0.01;
      const cross = data.nodes[a].group === data.nodes[b].group ? 1 : 0.15;
      const f = (K * cross * Math.min(d - REST, 40)) / d / Math.max(1, Math.min(data.nodes[a].deg, data.nodes[b].deg));
      force[a * 3] += ex * f; force[a * 3 + 1] += ey * f; force[a * 3 + 2] += ez * f;
      force[b * 3] -= ex * f; force[b * 3 + 1] -= ey * f; force[b * 3 + 2] -= ez * f;
    }
    const alpha = Math.max(0.05, 1 - this.iter / this.maxIter);
    for (let i = 0; i < n; i++) {
      const g = data.nodes[i].group;
      for (let a = 0; a < 3; a++) {
        const p = pos[i * 3 + a];
        force[i * 3 + a] += (this.centers[g * 3 + a] - p) * 0.02 - p * 0.0004;
      }
      const fx = force[i * 3], fy = force[i * 3 + 1], fz = force[i * 3 + 2];
      const fm = Math.sqrt(fx * fx + fy * fy + fz * fz);
      const cap = fm > 4 ? 4 / fm : 1;
      for (let a = 0; a < 3; a++) {
        let v = (vel[i * 3 + a] + force[i * 3 + a] * cap) * 0.8;
        if (v > 6) v = 6; else if (v < -6) v = -6;
        vel[i * 3 + a] = v;
        pos[i * 3 + a] += v * alpha;
      }
    }
  }

  private updateLines() {
    const { data, pos, linePos } = this;
    for (let e = 0; e < data.edges.length; e++) {
      const [a, b] = data.edges[e];
      const o = e * 6;
      linePos[o] = pos[a * 3]; linePos[o + 1] = pos[a * 3 + 1]; linePos[o + 2] = pos[a * 3 + 2];
      linePos[o + 3] = pos[b * 3]; linePos[o + 4] = pos[b * 3 + 1]; linePos[o + 5] = pos[b * 3 + 2];
    }
    (this.lineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private pick(px: number, py: number): number {
    if (!this.opt.notes) return -1;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const sp = this.opt.spread;
    let best = -1, bestScore = Infinity;
    const v = this.tmp;
    for (let i = 0; i < this.n; i++) {
      if (this.alphas[i] < 0.2) continue;
      v.set(this.pos[i * 3] * sp, this.pos[i * 3 + 1] * sp, this.pos[i * 3 + 2] * sp).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      const sx = (v.x * 0.5 + 0.5) * w, sy = (1 - (v.y * 0.5 + 0.5)) * h;
      const d = Math.hypot(sx - px, sy - py);
      const reach = 9 + this.sizes[i] * 0.9 * this.opt.size;
      if (d > reach) continue;
      const score = d / reach + v.z * 0.15;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  /** Labels for the most linked notes, skipping any that would overlap one already placed. */
  private updateLabels() {
    if (!this.opt.labels) return;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const sp = this.opt.spread;
    const v = this.tmp;
    const placed: [number, number, number, number][] = [];
    this.labelIdx.forEach((i, k) => {
      const el = this.labelEls[k];
      if (this.opt.layout === "blackhole" && k > 4) { el.style.display = "none"; return; }
      v.set(this.pos[i * 3] * sp, this.pos[i * 3 + 1] * sp, this.pos[i * 3 + 2] * sp).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02 || this.alphas[i] < 0.5) { el.style.display = "none"; return; }
      const x = (v.x * 0.5 + 0.5) * w + 10, y = (1 - (v.y * 0.5 + 0.5)) * h - 7;
      const bw = el.textContent ? el.textContent.length * 6 + 8 : 60;
      for (const p of placed) if (x < p[0] + p[2] && x + bw > p[0] && y < p[1] + p[3] && y + 14 > p[1]) { el.style.display = "none"; return; }
      placed.push([x, y, bw, 14]);
      el.style.display = "block";
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }


  /** Light up notes an AI is reading: a pulsing ring with the agent's name, and a trail joining the most recent ones. */
  markAgent(paths: string[], who: string, kind = "read") {
    const now = performance.now();
    for (const p of paths.slice(0, 12)) {
      const i = this.data.byPath.get(p);
      if (i === undefined) continue;
      const old = this.agentMarks.findIndex((m) => m.i === i);
      if (old >= 0) { this.agentMarks[old].el.remove(); this.agentMarks.splice(old, 1); }
      const el = document.createElement("div");
      el.className = "mb-agent-ping mb-agent-" + kind;
      const ring = document.createElement("i"), tag = document.createElement("b");
      tag.textContent = `${who} ${kind === "write" ? "wrote" : kind === "search" ? "found" : "reading"}: ${this.data.nodes[i].title}`;
      el.append(ring, tag); el.style.display = "none";
      this.container.appendChild(el);
      this.agentMarks.push({ i, who, t0: now, el });
    }
    while (this.agentMarks.length > 14) { this.agentMarks[0].el.remove(); this.agentMarks.shift(); }
  }

  private updateAgent(now: number) {
    if (!this.agentMarks.length) { if (this.trail) this.trail.visible = false; return; }
    const w = this.container.clientWidth, h = this.container.clientHeight, sp = this.opt.spread, v = this.tmp;
    this.agentMarks = this.agentMarks.filter((m) => {
      const age = (now - m.t0) / 1000;
      if (age > 16) { m.el.remove(); return false; }
      v.set(this.pos[m.i * 3] * sp, this.pos[m.i * 3 + 1] * sp, this.pos[m.i * 3 + 2] * sp).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { m.el.style.display = "none"; return true; }
      const x = (v.x * 0.5 + 0.5) * w, y = (1 - (v.y * 0.5 + 0.5)) * h;
      m.el.style.display = "block"; m.el.style.opacity = String(age > 12 ? Math.max(0, (16 - age) / 4) : 1);
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      return true;
    });
    if (!this.trail) {
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
      this.trail = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffb35a, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, ...SCREEN }));
      this.trail.frustumCulled = false; this.trail.renderOrder = 5; this.world.add(this.trail);
    }
    const attr = this.trail.geometry.getAttribute("position") as THREE.BufferAttribute;
    const n = this.agentMarks.length;
    for (let k = 0; k < n; k++) { const i = this.agentMarks[k].i; attr.setXYZ(k, this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); }
    attr.needsUpdate = true; this.trail.geometry.setDrawRange(0, n); this.trail.visible = n > 1;
  }

  private updatePills() {
    if (!this.opt.labels || NO_PILLS.has(this.opt.layout)) { for (const p of this.pills) p.el.style.display = "none"; return; }
    this.frameNo++;
    const G = this.data.groups.length;
    if (this.frameNo % 12 === 1) {
      for (let g = 0; g < G; g++) {
        let sx = 0, sy = 0, sz = 0, c = 0;
        const arr = this.byGroupIdx[g];
        const step = Math.max(1, Math.floor(arr.length / 60));
        for (let k = 0; k < arr.length; k += step) { const i = arr[k]; sx += this.pos[i * 3]; sy += this.pos[i * 3 + 1]; sz += this.pos[i * 3 + 2]; c++; }
        let cx = c ? sx / c : 0, cy = c ? sy / c : 0, cz = c ? sz / c : 0;
        if (this.opt.layout === "brain" && c) {
          // a wedge of a shell has its middle inside the brain: put the label on the surface instead
          let r2 = 0;
          for (let k = 0; k < arr.length; k += step) { const i = arr[k]; r2 += (this.pos[i * 3] - cx) ** 2 + (this.pos[i * 3 + 1] - cy) ** 2 + (this.pos[i * 3 + 2] - cz) ** 2; }
          const rms = Math.sqrt(r2 / c), len = Math.hypot(cx, cy, cz) || 1;
          cx += (cx / len) * rms * 0.9; cy += (cy / len) * rms * 0.9; cz += (cz / len) * rms * 0.9;
        }
        this.centroid[g * 3] = cx; this.centroid[g * 3 + 1] = cy; this.centroid[g * 3 + 2] = cz;
      }
    }
    const w = this.container.clientWidth, h = this.container.clientHeight, sp = this.opt.spread, v = this.tmp;
    const placed: [number, number, number][] = [];
    // biggest clusters get their spot first
    for (const p of this.pills) {
      v.set(this.centroid[p.g * 3] * sp, this.centroid[p.g * 3 + 1] * sp, this.centroid[p.g * 3 + 2] * sp).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { p.el.style.display = "none"; continue; }
      const x = (v.x * 0.5 + 0.5) * w;
      let y = (1 - (v.y * 0.5 + 0.5)) * h;
      const bw = (p.el.textContent ? p.el.textContent.length : 10) * 6.6 + 40;
      for (let tries = 0; tries < 8; tries++) {
        const hit = placed.find((q) => Math.abs(q[0] - x) < (q[2] + bw) / 2 && Math.abs(q[1] - y) < 24);
        if (!hit) break;
        y = hit[1] + 25;
      }
      placed.push([x, y, bw]);
      p.el.style.display = "flex";
      p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      (p.el.firstChild as HTMLElement).style.background = this.groupColor(p.g);
      p.el.classList.toggle("is-on", this.groupFilter === p.g);
      p.el.style.opacity = this.groupFilter >= 0 && this.groupFilter !== p.g ? "0.35" : "1";
    }
  }

  private frameErrors = 0;
  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    try { this.frameBody(); this.frameErrors = 0; }
    catch (e) {   // never let one bad frame freeze the view: keep looping, and after repeated failures fall back to the default view
      if (++this.frameErrors === 30) { try { this.flyToFrame(this.frameFor(this.opt.layout), true); this.controls.autoRotate = this.opt.rotate; } catch { /* ignore */ } }
      if (this.frameErrors < 3) console.error("brain frame", e);
    }
  };
  private frameBody() {
    // the black hole is a wall of light from close up: never let the camera sit inside the glow
    this.controls.minDistance = this.opt.layout === "blackhole" ? 360 : 18;
    if (this.opt.rotate && !this.fly && !this.controls.autoRotate && !this.resumeTimer) this.controls.autoRotate = true;
    if (this.container.clientWidth < 10 || this.container.clientHeight < 10) return;
    const now = performance.now();
    const dt = this.lastT ? Math.min(0.1, (now - this.lastT) / 1000) : 0.016;
    this.lastT = now;
    this.pointMat.uniforms.uTime.value = now * 0.001;

    let moved = false;
    if (this.morphing && this.targetsEff && this.morphFrom) {
      const k = Math.min(1, (now - this.morphT0) / Math.max(1, this.morphDur));
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (this.opt.layout === "solar") this.solarT += dt * this.opt.speed;
      const c = new THREE.Vector3();
      for (let i = 0; i < this.n; i++) {
        let tx = this.targetsEff[i * 3], ty = this.targetsEff[i * 3 + 1], tz = this.targetsEff[i * 3 + 2];
        if (this.opt.layout === "solar") { this.solarCenter(this.planetOf[i], c); tx += c.x; ty += c.y; tz += c.z; }
        this.pos[i * 3] = this.morphFrom[i * 3] + (tx - this.morphFrom[i * 3]) * e;
        this.pos[i * 3 + 1] = this.morphFrom[i * 3 + 1] + (ty - this.morphFrom[i * 3 + 1]) * e;
        this.pos[i * 3 + 2] = this.morphFrom[i * 3 + 2] + (tz - this.morphFrom[i * 3 + 2]) * e;
      }
      if (k >= 1) { this.morphing = false; this.applyVisibility(); }
      moved = true;
    } else if (this.opt.layout === "solar" && this.targets) {
      this.solarT += dt * this.opt.speed;
      const c = new THREE.Vector3();
      for (let i = 0; i < this.n; i++) {
        this.solarCenter(this.planetOf[i], c);
        this.pos[i * 3] = this.targets[i * 3] + c.x; this.pos[i * 3 + 1] = this.targets[i * 3 + 1] + c.y; this.pos[i * 3 + 2] = this.targets[i * 3 + 2] + c.z;
      }
      moved = true;
    } else if (this.opt.layout === "clusters" && this.iter < this.maxIter) {
      for (let k = 0; k < 4 && this.iter < this.maxIter; k++) { this.stepLayout(); this.iter++; }
      if (this.iter >= this.maxIter) { this.forcePos = this.pos.slice(); this.applyVisibility(); }
      moved = true;
    }
    if (moved) {
      (this.pointsGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.updateLines();
    }

    this.stepFly();
    this.controls.update();
    this.backdrop.rotation.y += 0.00004 * this.opt.speed;
    this.nebula.rotation.y -= 0.00005 * this.opt.speed;
    if (this.opt.pulses) this.updatePulses(dt);

    if (this.composer && this.opt.glow > 0.01) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.updatePills();
    this.updateLabels();
    this.backdrop.position.copy(this.camera.position);
    if (this.opt.layout === "solar") this.planetGlow.forEach((sp, k) => { this.solarCenter(k, this.tmpP); sp.position.copy(this.tmpP); });
    this.updateAgent(now);
    if (this.opt.layout === "blackhole") {
      this.camera.updateMatrixWorld();
      this.holeU.on.value = 1;
      this.holeU.c.value.set(0, 0, 0).applyMatrix4(this.world.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
      this.holeU.r.value = 150 * this.opt.spread;
    } else this.holeU.on.value = 0;
  };
}

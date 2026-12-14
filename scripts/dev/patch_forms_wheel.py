base = 'D:/Tools/secondbrain/src/renderer/'
def rd(p): return open(base + p, encoding='utf8').read()
def wr(p, s): open(base + p, 'w', encoding='utf8').write(s)

# ---------- 3D: replace Clusters + Timeline with Helix + Globe ----------
b = rd('ui/brain3d.ts')
b = b.replace('"year";\nexport type ColorBy', '"year" | "helix" | "globe";\nexport type ColorBy', 1)
b = b.replace('  { id: "clusters", label: "Clusters" },\n  { id: "timeline", label: "Timeline" },', '  { id: "helix", label: "DNA helix" },\n  { id: "globe", label: "Globe" },', 1)
b = b.replace('      case "timeline": return', '''      case "helix": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(1, 0.1, 0.9), dist: 820 };
      case "globe": return { target: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0.2, 0.3, 1), dist: 640 };
      case "timeline": return''', 1)
b = b.replace('    else if (kind === "timeline") this.fillTimeline(t);', '    else if (kind === "timeline") this.fillTimeline(t);\n    else if (kind === "helix") this.fillHelix(t);\n    else if (kind === "globe") this.fillGlobe(t);', 1)
b = b.replace('  /** A spiral: height is time,', '''  /** A DNA double helix: newest notes on top, two strands, folders keep their colour. */
  private fillHelix(t: Float32Array) {
    const { data, n } = this;
    const rnd = mulberry32(52), gauss = this.gaussFn(rnd);
    const span = Math.max(1, this.tMax - this.tMin);
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i];
      const f = (nd.mtime - this.tMin) / span;
      const strand = i % 2;
      const a = f * Math.PI * 2 * 7 + strand * Math.PI;
      const r = 78 + gauss() * 9;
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

  /** A spiral: height is time,''', 1)
wr('ui/brain3d.ts', b)

# ---------- charts: follow the accent colour ----------
c = rd('ui/charts.ts')
c = c.replace('const LEVEL = ["#161a21", "#5a3d17", "#9a6420", "#e9a04b", "#ffd08a"];', '''const acc = accentHex();
  const LEVEL = ["#161a21", mix(acc, "#161a21", 0.4), mix(acc, "#161a21", 0.7), acc, mix(acc, "#ffffff", 0.45)];''', 1)
c = c.replace('function title(el: SVGElement', '''export function accentHex(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : "#e9a04b";
}
/** Mix two #rrggbb colours: k=0 gives a, k=1 gives b. */
export function mix(a: string, b: string, k: number): string {
  const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(p(a, i) * (1 - k) + p(b, i) * k).toString(16).padStart(2, "0")).join("");
}
function title(el: SVGElement''', 1)
c = c.replace('{ key: "notes", color: "#e9a04b", label: "notes" },', '{ key: "notes", color: accentHex(), label: "notes" },', 1)
c = c.replace('sv("stop", { offset: "0%", "stop-color": "#f6c37e" }, lg); sv("stop", { offset: "100%", "stop-color": "#e9a04b", "stop-opacity": 0.55 }, lg);', 'sv("stop", { offset: "0%", "stop-color": mix(accentHex(), "#ffffff", 0.3) }, lg); sv("stop", { offset: "100%", "stop-color": accentHex(), "stop-opacity": 0.55 }, lg);', 1)
wr('ui/charts.ts', c)

d = rd('ui/dashboard.ts')
d = d.replace('"#e9a04b"],', 'accentHex()],', 1)
d = d.replace('import { areaChart,', 'import { accentHex, areaChart,', 1)
wr('ui/dashboard.ts', d)

bc = rd('ui/brain.css')
bc = bc.replace('#e9a04b', 'var(--acc)').replace('rgba(233,160,75,.5)', 'rgba(var(--acc-rgb),.5)').replace('rgba(233,160,75,.08)', 'rgba(var(--acc-rgb),.08)').replace('rgba(233,160,75,.16)', 'rgba(var(--acc-rgb),.16)')
bc += '''
.mb-heat{max-width:1040px}
.mb-main{scroll-behavior:smooth}
.mb-tile::before{height:3px;border-radius:3px 3px 0 0}
.mb-tile{background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(255,255,255,.01)),var(--mb-panel)}
.mb-card{background:linear-gradient(180deg,rgba(255,255,255,.03),rgba(255,255,255,0) 60%),var(--mb-panel)}
'''
wr('ui/brain.css', bc)

# ---------- colour wheel ----------
a = rd('app.js')
a = a.replace('''  const a = ACCENTS[SET.accent] || ACCENTS.amber, r = document.documentElement.style;''', '''  const a = SET.accent === "custom" && /^#[0-9a-f]{6}$/i.test(SET.accentHex || "") ? [SET.accentHex, [1, 3, 5].map((i) => parseInt(SET.accentHex.slice(i, i + 2), 16)).join(",")] : ACCENTS[SET.accent] || ACCENTS.amber, r = document.documentElement.style;''', 1)
a = a.replace('''    b.append(row("Accent colour", "Used for highlights, switches and the active tab.", sw));''', '''    const wheelBtn = mk("button", "swatch wheel" + (SET.accent === "custom" ? " on" : ""), ""); wheelBtn.title = "Pick any colour";
    if (SET.accent === "custom") wheelBtn.style.setProperty("--cur", SET.accentHex);
    wheelBtn.onclick = (e) => { e.stopPropagation(); openWheel(wheelBtn, SET.accentHex || ACCENTS[SET.accent]?.[0] || "#e9a04b", (hex) => { SET.accent = "custom"; SET.accentHex = hex; saveSet(); applySettings(); wheelBtn.style.setProperty("--cur", hex); sw.querySelectorAll(".swatch:not(.wheel)").forEach((x) => x.classList.remove("on")); wheelBtn.classList.add("on"); }); };
    sw.append(wheelBtn);
    b.append(row("Accent colour", "Pick a preset or open the colour wheel for any colour. It recolours the whole app, charts included.", sw));''', 1)
a = a.replace('// ---------- settings (Obsidian-style', r'''// ---------- colour wheel ----------
const hsv2hex = (h, s, v) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""); };
const hex2hsv = (hex) => { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, mx ? d / mx : 0, mx]; };
function openWheel(anchor, startHex, onPick) {
  document.getElementById("wheel")?.remove();
  let [H, Sa, V] = hex2hsv(/^#[0-9a-f]{6}$/i.test(startHex) ? startHex : "#e9a04b");
  const pop = mk("div", "", `<div class="wh-disc"><i class="wh-dot"></i></div><label class="wh-bri">Brightness<input type="range" min="15" max="100" step="1"></label><div class="wh-row"><i class="wh-prev"></i><input class="wh-hex" maxlength="7" spellcheck="false"></div>`);
  pop.id = "wheel"; document.body.append(pop);
  const disc = pop.querySelector(".wh-disc"), dot = pop.querySelector(".wh-dot"), range = pop.querySelector("input[type=range]"), hexIn = pop.querySelector(".wh-hex"), prev = pop.querySelector(".wh-prev");
  const R = 90;
  const paint = (fire) => {
    const hex = hsv2hex(H, Sa, V), a = (H * Math.PI) / 180;
    dot.style.left = R + Math.cos(a) * Sa * R + "px"; dot.style.top = R - Math.sin(a) * Sa * R + "px"; dot.style.background = hex;
    disc.style.setProperty("--v", V); prev.style.background = hex; if (document.activeElement !== hexIn) hexIn.value = hex; range.value = Math.round(V * 100);
    if (fire) onPick(hex);
  };
  const fromPointer = (e) => { const r = disc.getBoundingClientRect(), x = e.clientX - r.left - R, y = R - (e.clientY - r.top); const d = Math.min(R, Math.hypot(x, y)); H = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360; Sa = d / R; paint(true); };
  disc.addEventListener("pointerdown", (e) => { disc.setPointerCapture(e.pointerId); fromPointer(e); disc.onpointermove = fromPointer; });
  disc.addEventListener("pointerup", () => { disc.onpointermove = null; });
  range.oninput = () => { V = range.value / 100; paint(true); };
  hexIn.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(hexIn.value)) { [H, Sa, V] = hex2hsv(hexIn.value); paint(true); } };
  const ar = anchor.getBoundingClientRect();
  pop.style.left = Math.min(ar.left, innerWidth - 232) + "px"; pop.style.top = Math.min(ar.bottom + 8, innerHeight - 330) + "px";
  paint(false);
  const close = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener("pointerdown", close, true); } };
  setTimeout(() => document.addEventListener("pointerdown", close, true), 0);
}

// ---------- settings (Obsidian-style''', 1)
wr('app.js', a)

s = rd('style.css')
s += '''
/* colour wheel */
.swatch.wheel{background:conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)!important;position:relative}
.swatch.wheel.on::after{content:"";position:absolute;inset:6px;border-radius:50%;background:var(--cur,#fff);border:2px solid #0e1013}
#wheel{position:fixed;z-index:99;width:220px;padding:14px;background:var(--panel);border:1px solid var(--line2);border-radius:16px;box-shadow:0 22px 60px rgba(0,0,0,.7);animation:fadein .12s ease-out}
.wh-disc{position:relative;width:180px;height:180px;margin:0 auto;border-radius:50%;cursor:crosshair;touch-action:none;
  background:radial-gradient(circle,#fff 0,rgba(255,255,255,0) 70%),conic-gradient(from 90deg,#f00,#f0f,#00f,#0ff,#0f0,#ff0,#f00);filter:brightness(var(--v,1))}
.wh-dot{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1px #000,0 2px 8px rgba(0,0,0,.6);pointer-events:none}
.wh-bri{display:block;margin-top:12px;color:var(--faint);font-size:11px}.wh-bri input{width:100%;margin-top:4px;accent-color:var(--acc)}
.wh-row{display:flex;gap:8px;align-items:center;margin-top:10px}.wh-prev{width:30px;height:30px;border-radius:8px;border:1px solid var(--line2);flex:none}
.wh-hex{flex:1;padding:6px 9px;font-family:ui-monospace,Consolas,monospace}
'''
wr('style.css', s)
print('ok')

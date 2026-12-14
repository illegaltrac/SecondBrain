// Small canvas previews of every graph shape, drawn as glowing dots in the current theme colours.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const TAU = Math.PI * 2;

// Each generator returns points as [x, y, z, colourIndex] roughly inside a unit cube.
const GEN = {
  blackhole(r, n) { const p = []; for (let i = 0; i < n; i++) { const a = r() * TAU, d = 0.28 + Math.pow(r(), 0.8) * 0.7; p.push([Math.cos(a) * d, (r() - 0.5) * 0.05, Math.sin(a) * d * 0.9, i % 3]); } for (let i = 0; i < n * 0.12; i++) { const y = (r() - 0.5) * 2; p.push([(r() - 0.5) * 0.05, y, (r() - 0.5) * 0.05, 0]); } return p; },
  galaxy(r, n) { const p = []; for (let i = 0; i < n; i++) { const arm = i % 3, t = Math.pow(r(), 0.7), a = t * 7 + arm * (TAU / 3), d = 0.08 + t * 0.9; p.push([Math.cos(a) * d + (r() - 0.5) * 0.08, (r() - 0.5) * 0.04, Math.sin(a) * d + (r() - 0.5) * 0.08, arm]); } return p; },
  brain(r, n) { const p = []; for (let i = 0; i < n; i++) { const side = i % 2 ? 1 : -1, u = r() * 2 - 1, th = r() * TAU, s = Math.sqrt(1 - u * u), w = 1 + 0.12 * Math.sin(th * 7 + u * 9); p.push([side * 0.1 + side * Math.abs(Math.cos(th) * s) * 0.5 * w, u * 0.42 * w, Math.sin(th) * s * 0.6 * w, i % 4]); } return p; },
  solar(r, n) { const p = []; for (let i = 0; i < n * 0.25; i++) { const u = r() * 2 - 1, th = r() * TAU, s = Math.sqrt(1 - u * u); p.push([Math.cos(th) * s * 0.14, u * 0.14, Math.sin(th) * s * 0.14, 3]); } for (let k = 1; k <= 4; k++) { const R = 0.2 + k * 0.17, c = r() * TAU; for (let i = 0; i < n * 0.18; i++) { const a = r() < 0.55 ? c + (r() - 0.5) * 0.7 : r() * TAU; const sp = r() < 0.55 ? 1 : 0.2; p.push([Math.cos(a) * R, (r() - 0.5) * 0.02, Math.sin(a) * R, (k - 1) % 4]); void sp; } } return p; },
  human(r, n) { const p = []; const add = (cx, cy, rx, ry, m, c) => { for (let i = 0; i < m; i++) { const a = r() * TAU, d = Math.sqrt(r()); p.push([cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, (r() - 0.5) * 0.08, c]); } }; add(0, 0.78, 0.11, 0.12, n * 0.1, 0); add(0, 0.32, 0.2, 0.34, n * 0.35, 1); add(-0.3, 0.3, 0.06, 0.3, n * 0.12, 2); add(0.3, 0.3, 0.06, 0.3, n * 0.12, 2); add(-0.09, -0.4, 0.07, 0.4, n * 0.15, 3); add(0.09, -0.4, 0.07, 0.4, n * 0.15, 3); return p; },
  helix(r, n) { const p = []; for (let i = 0; i < n; i++) { const f = i / n, s = i % 2, a = f * TAU * 3 + s * Math.PI; p.push([Math.cos(a) * 0.3 + (r() - 0.5) * 0.03, (f - 0.5) * 1.8, Math.sin(a) * 0.3 + (r() - 0.5) * 0.03, s]); if (i % 14 === 0) { const rr = r(); p.push([Math.cos(a) * 0.3 * (1 - 2 * rr), (f - 0.5) * 1.8, Math.sin(a) * 0.3 * (1 - 2 * rr), 2]); } } return p; },
  globe(r, n) { const p = []; for (let i = 0; i < n; i++) { const u = r() * 2 - 1, th = r() * TAU, s = Math.sqrt(1 - u * u), c = Math.floor(((th / TAU) * 5 + (u + 1) * 1.5)) % 4; p.push([Math.cos(th) * s * 0.7, u * 0.7, Math.sin(th) * s * 0.7, c]); } for (let i = 0; i < n * 0.15; i++) { const a = r() * TAU; p.push([Math.cos(a) * 0.95, (r() - 0.5) * 0.04, Math.sin(a) * 0.95, 1]); } return p; },
  year(r, n) { const p = []; for (let i = 0; i < n; i++) { const f = i / n, a = f * TAU * 7, d = 0.12 + f * 0.7; p.push([Math.cos(a) * d + (r() - 0.5) * 0.04, (f - 0.5) * 1.1, Math.sin(a) * d + (r() - 0.5) * 0.04, Math.floor(f * 4)]); } return p; },
  blocks(r, n) { const p = []; const G = 7; for (let i = 0; i < n; i++) { const gx = Math.floor(r() * G), gz = Math.floor(r() * G), hgt = 0.1 + Math.abs(Math.sin(gx * 1.7 + gz * 2.3)) * 0.9; p.push([(gx - G / 2) * 0.16 + (r() - 0.5) * 0.1, r() * hgt - 0.4, (gz - G / 2) * 0.16 + (r() - 0.5) * 0.1, (gx + gz) % 4]); } return p; },
  orbs(r, n) { const p = []; const C = [[-0.45, 0.1, 0.1], [0.4, 0.25, -0.1], [0, -0.4, 0.3], [0.1, 0.5, 0.2], [-0.2, -0.1, -0.4], [0.5, -0.3, -0.2]]; for (let i = 0; i < n; i++) { const k = i % C.length, u = r() * 2 - 1, th = r() * TAU, s = Math.sqrt(1 - u * u), R = 0.17 + (k % 3) * 0.04; p.push([C[k][0] + Math.cos(th) * s * R, C[k][1] + u * R, C[k][2] + Math.sin(th) * s * R, k % 4]); } return p; },
  radial(r, n) { const p = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, d = 0.8 + (r() - 0.5) * 0.06; p.push([Math.cos(a) * d, (r() - 0.5) * 0.06, Math.sin(a) * d, Math.floor((i / n) * 4)]); } for (let i = 0; i < n * 0.25; i++) { const a = r() * TAU, b = r() * TAU, t = r(); p.push([(Math.cos(a) * (1 - t) + Math.cos(b) * t) * 0.8, 0, (Math.sin(a) * (1 - t) + Math.sin(b) * t) * 0.8, 2]); } return p; },
  clusters(r, n) { const p = []; const C = [[-0.5, -0.2, 0], [0.1, 0.3, 0.3], [0.5, -0.3, -0.2], [-0.1, -0.55, 0.3], [0.2, 0.7, -0.2], [-0.6, 0.5, 0.2]]; for (let i = 0; i < n; i++) { const k = i % C.length, s = 0.09 + (k % 3) * 0.05; p.push([C[k][0] + (r() + r() + r() - 1.5) * s * 2, C[k][1] + (r() + r() + r() - 1.5) * s * 2, C[k][2] + (r() - 0.5) * s, k % 4]); } return p; },
  tree(r, n) { const p = []; for (let i = 0; i < n * 0.2; i++) p.push([(r() - 0.5) * 0.08, -0.9 + r() * 0.9, (r() - 0.5) * 0.08, 3]); for (let i = 0; i < n * 0.8; i++) { const g = i % 6, a = g * 1.0, u = r(), base = -0.35 + g * 0.1; p.push([Math.cos(a) * u * 0.7 + (r() - 0.5) * 0.12, base + u * 0.45 + Math.sin(u * 3) * 0.1 + (r() - 0.5) * 0.1, Math.sin(a) * u * 0.7 + (r() - 0.5) * 0.12, g % 3]); } return p; },
  mountains(r, n) { const p = []; for (let i = 0; i < n; i++) { const row = i % 6, x = (r() - 0.5) * 1.9, h = (Math.sin(x * 3.2 + row * 1.3) * 0.5 + Math.sin(x * 7 + row) * 0.2 + 0.7) * 0.5; p.push([x, h - 0.3 + (r() - 0.5) * 0.04, (row - 2.5) * 0.18, row % 4]); } return p; },
  rings(r, n) { const p = []; for (let i = 0; i < n; i++) { const k = i % 7, a = r() * TAU, d = 0.12 + k * 0.12; p.push([Math.cos(a) * d, (r() - 0.5) * 0.05, Math.sin(a) * d, k % 4]); } return p; },
};

const cache = new Map();
function dot(color) {
  let c = cache.get(color); if (c) return c;
  c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, "#fff"); gr.addColorStop(0.25, color); gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32); cache.set(color, c); return c;
}

export function drawShape(canvas, id, palette) {
  const W = canvas.width, H = canvas.height, g = canvas.getContext("2d");
  g.clearRect(0, 0, W, H);
  const gen = GEN[id] || GEN.clusters, pts = gen(rng(id.length * 977 + id.charCodeAt(0)), 520);
  const tilt = id === "human" || id === "helix" || id === "tree" ? 0.1 : 0.62, yaw = id === "human" ? 0 : 0.5;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  const sc = Math.min(W, H) * 0.46;
  g.globalCompositeOperation = "lighter";
  for (const [x, y, z, c] of pts) {
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy, y1 = y * ct - z1 * st, z2 = y * st + z1 * ct;
    const px = W / 2 + x1 * sc, py = H / 2 - y1 * sc, s = 2.6 + z2 * 0.8;
    g.globalAlpha = 0.55 + Math.max(-0.25, Math.min(0.3, z2 * 0.25));
    const col = palette[c % palette.length], d = dot(col);
    g.drawImage(d, px - s * 1.4, py - s * 1.4, s * 2.8, s * 2.8);
  }
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
}

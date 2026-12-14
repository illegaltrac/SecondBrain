// Screenshot a hidden/minimized window: turns on focus emulation so the page keeps rendering, then captures.
import fs from "fs";
const [expr, out, wait] = [process.argv[2], process.argv[3], +(process.argv[4] || 1200)];
const l = await (await fetch(`http://127.0.0.1:${process.env.CDP || 9333}/json`)).json();
const ws = new WebSocket(l.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const call = (method, params = {}) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener("message", h); r(d.result); } }; ws.addEventListener("message", h); ws.send(JSON.stringify({ id: i, method, params })); });
await call("Emulation.setFocusEmulationEnabled", { enabled: true });
await call("Page.setWebLifecycleState", { state: "active" }).catch(() => {});
await call("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
if (expr && expr !== "-") await call("Runtime.evaluate", { expression: expr, awaitPromise: true });
await new Promise((r) => setTimeout(r, wait));
const s = await Promise.race([call("Page.captureScreenshot", { format: "png", fromSurface: true }), new Promise((r) => setTimeout(() => r(null), 12000))]);
if (!s) { console.log("capture timed out (window hidden)"); process.exit(2); }
fs.writeFileSync(out, Buffer.from(s.data, "base64")); console.log("saved", out); process.exit(0);

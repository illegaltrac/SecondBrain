// Prints per-process memory of the running test instance, optionally after running an expression in the page.
const port = process.env.CDP || 9444;
const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(l.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const call = (method, params = {}) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener("message", h); r(d.result); } }; ws.addEventListener("message", h); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await call("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
if (process.argv[2]) await ev(process.argv[2]);
await new Promise((r) => setTimeout(r, Number(process.argv[3] || 1500)));
const d = await ev("window.sb.memDetail()");
const heap = await ev("(performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576) : -1)");
const total = d.procs.reduce((a, p) => a + p.mb, 0);
console.log(`TOTAL ${total} MB | ` + d.procs.map((p) => p.type + " " + p.mb).join(", ") + ` | main heap ${d.main.heap} ext ${d.main.external} buf ${d.main.buffers} | lc buffers ${d.lcMB} MB (${d.notes} notes) | renderer JS heap ${heap}`);
process.exit(0);

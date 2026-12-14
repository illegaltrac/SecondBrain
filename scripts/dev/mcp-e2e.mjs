// End-to-end check of the MCP chat loop against a hidden test instance (SB_PORT=48999, CDP 9444).
import { spawn } from "node:child_process";
const CDP = 9444;
const l = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(l.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiters = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiters.get(d.id)?.(d.result?.result?.value ?? d.result); };
const ev = (expr) => new Promise((r) => { const id = ++n; waiters.set(id, r); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("enable control:", await ev("sb.agent.enable(true)"));
const udir = process.env.SB_USERDATA;
const mcp = spawn("node", ["D:/Tools/secondbrain/mcp/server.mjs"], { env: { ...process.env, SB_PORT: "48999", SB_USERDATA: udir }, stdio: ["pipe", "pipe", "inherit"] });
let buf = ""; const got = new Map();
mcp.stdout.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); got.get(m.id)?.(m); } });
const rpc = (id, method, params) => new Promise((r) => { got.set(id, r); mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
await rpc(1, "initialize", { protocolVersion: "2024-11-05", clientInfo: { name: "claude-code" }, capabilities: {} });
await sleep(800);
console.log("agents seen:", JSON.stringify(await ev("sb.mcp.status()")));
// the user types a question in the app
await ev(`(async()=>{ document.querySelector('.rb[data-v=chat]').click(); await new Promise(r=>setTimeout(r,2500)); document.querySelector('#chat-in').value='what is the vault about?'; document.querySelector('#chat-send').click(); return 1 })()`);
const w = await rpc(2, "tools/call", { name: "wait_for_user_message", arguments: {} });
console.log("agent received:", w.result.content[0].text.replace(/\s+/g, " ").slice(0, 220));
const id = JSON.parse(w.result.content[0].text).messages[0].id;
const s = await rpc(3, "tools/call", { name: "say_in_app", arguments: { text: "It is a Roblox game vault.", reply_to: id } });
console.log("say:", s.result.content[0].text.replace(/\s+/g, " "));
await sleep(600);
console.log("chat now:", await ev("[...document.querySelectorAll('#chat-log .msg, #chat-log .think')].map(e=>e.className+': '+e.textContent.slice(0,60)).join(' | ')"));
mcp.kill(); process.exit(0);

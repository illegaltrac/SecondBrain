#!/usr/bin/env node
// SecondBrain MCP server (stdio, no dependencies). Lets any MCP-capable AI (Claude, ChatGPT, Cursor, Codex, ...) read the
// vault, write notes, speak in the app's chat and drive the UI. Needs the SecondBrain app running.
//
//   { "mcpServers": { "secondbrain": { "command": "node", "args": ["<path>/mcp/server.mjs"] } } }
import { call, NOT_RUNNING } from "../cli/common.mjs";

const INFO = { name: "secondbrain", version: "0.2.0" };
let CLIENT = process.env.SB_FROM || "AI";
const S = (props, required = []) => ({ type: "object", properties: props, required });
const str = (d) => ({ type: "string", description: d });

const TOOLS = [
  { name: "vault_map", description: "START HERE. One-screen overview of the vault (folders, most-linked notes, recent edits, tags) in about 500 tokens. Replaces listing directories and opening index notes.", inputSchema: S({}), run: () => get("/map") },
  { name: "get_context", description: "BEST WAY TO ANSWER A QUESTION. Returns only the relevant passages from the top notes, inside a token budget, and never resends a note you already received unchanged. Far cheaper than opening files.", inputSchema: S({ question: str("the question or topic"), max_tokens: { type: "number", description: "budget, default 2500" }, limit: { type: "number", description: "max notes, default 6" } }, ["question"]), run: (a) => get(`/context?q=${enc(a.question)}&n=${a.limit || 6}&max_tokens=${a.max_tokens || 2500}`) },
  { name: "search_notes", description: "Ranked search; returns one line per note (path | snippet). Use to find which note, then outline/read_note for the part you need.", inputSchema: S({ query: str("words to find"), limit: { type: "number" } }, ["query"]), run: (a) => get(`/search?q=${enc(a.query)}&n=${a.limit || 12}&format=text`) },
  { name: "outline", description: "Headings of a note with the token cost of each section. Use before read_note to pick the one section you need.", inputSchema: S({ path: str("note path or title") }, ["path"]), run: (a) => get(`/outline?path=${enc(a.path)}`) },
  { name: "read_note", description: "Read a note. Prefer section (a heading) or max_tokens over reading the whole note; long notes can be thousands of tokens.", inputSchema: S({ path: str("note path or title"), section: str("heading text to read only that section"), max_tokens: { type: "number", description: "truncate to this many tokens" } }, ["path"]), run: (a) => get(`/note?path=${enc(a.path)}${a.section ? "&section=" + enc(a.section) : ""}${a.max_tokens ? "&max_tokens=" + a.max_tokens : ""}`) },
  { name: "backlinks", description: "Notes that link to this note, with the linking sentence (one line each).", inputSchema: S({ path: str("note path or title") }, ["path"]), run: (a) => get(`/backlinks?path=${enc(a.path)}&format=text`) },
  { name: "recent_notes", description: "Most recently edited notes.", inputSchema: S({ limit: { type: "number" } }), run: (a) => get(`/recent?n=${a.limit || 15}`) },
  { name: "token_stats", description: "How many tokens SecondBrain has saved this agent so far (estimate).", inputSchema: S({}), run: () => get("/stats") },
  { name: "vault_status", description: "Vault name, counts, whether agent control is enabled.", inputSchema: S({}), run: () => get("/status") },
  { name: "write_note", description: "Create or overwrite a note (.md). Needs agent control enabled in the app. Prefer append_to_note or replace_in_note for existing notes.", inputSchema: S({ path: str("Folder/Note.md"), text: str("full markdown text"), overwrite: { type: "boolean", description: "default true" } }, ["path", "text"]), run: (a) => ctl("/write", a) },
  { name: "append_to_note", description: "Append text to the end of a note (creates it if missing).", inputSchema: S({ path: str("Folder/Note.md"), text: str("markdown to append") }, ["path", "text"]), run: (a) => ctl("/append", a) },
  { name: "replace_in_note", description: "Replace the first occurrence of exact text in a note.", inputSchema: S({ path: str("note path"), find: str("exact text to find"), replace: str("replacement") }, ["path", "find", "replace"]), run: (a) => ctl("/replace", a) },
  { name: "open_note", description: "Open a note in the app's window so the user sees it.", inputSchema: S({ path: str("note path") }, ["path"]), run: (a) => ctl("/open", a) },
  { name: "show_view", description: "Switch the app to a view: notes, dash (dashboard), brain (3D graph), chat, settings.", inputSchema: S({ view: { type: "string", enum: ["notes", "dash", "brain", "chat", "settings"] } }, ["view"]), run: (a) => ctl("/view", a) },
  { name: "wait_for_user_message", description: "CHAT WITH THE USER INSIDE SECONDBRAIN. Waits up to 25 seconds for a question the user typed in the app's Ask AI tab and returns it. Answer it with get_context (cheap) and then say_in_app with reply_to set to the message id. Then call this tool again, in a loop, for as long as the user is chatting.", inputSchema: S({}), run: () => ctl("/inbox?wait=25", undefined, "GET", 40000) },
  { name: "say_in_app", description: "Post a message from you into the app's chat so the user sees your reply inside SecondBrain. When answering a question from wait_for_user_message, pass its id as reply_to. Keep it short.", inputSchema: S({ text: str("markdown message"), from: str("your name, e.g. Claude"), reply_to: str("id from wait_for_user_message") }, ["text"]), run: (a) => ctl("/say", { text: a.text, from: a.from || CLIENT, reply_to: a.reply_to }) },
  { name: "app_state", description: "What the user is looking at: current view, open note, open tabs.", inputSchema: S({}), run: () => ctl("/state", undefined, "GET") },
  { name: "list_commands", description: "Commands from the command palette (core and plugins).", inputSchema: S({}), run: () => ctl("/commands", undefined, "GET") },
  { name: "run_command", description: "Run a command by id or name (see list_commands).", inputSchema: S({ id: str("command id or name") }, ["id"]), run: (a) => ctl("/command", a) },
  { name: "reindex", description: "Re-scan the vault after many files changed outside the app.", inputSchema: S({}), run: () => get("/reindex") },
];

const enc = encodeURIComponent;
async function get(p) { const r = await call(p, { agent: CLIENT }); return out(r); }
async function ctl(p, body, method = "POST", timeout) { const r = await call(p, { method, body, control: true, agent: CLIENT, timeout }); return out(r); }
function out(r) {
  if (!r) throw new Error(NOT_RUNNING);
  if (!r.ok) throw new Error((r.data && r.data.error) || "request failed (" + r.status + ")");
  return typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2);
}

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n"); }
function fault(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n"); }

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") { const cn = params && params.clientInfo && params.clientInfo.name; if (cn && !process.env.SB_FROM) CLIENT = String(cn).replace(/[-_]/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 24); }
  if (method === "initialize") call("/hello", { agent: CLIENT }).catch(() => {});
  if (method === "initialize") return reply(id, { protocolVersion: (params && params.protocolVersion) || "2024-11-05", capabilities: { tools: {} }, serverInfo: INFO, instructions: "SecondBrain exists to save tokens. Start with vault_map, answer questions with get_context, and read single sections (outline then read_note with section) instead of whole notes. write_note/append_to_note/say_in_app need agent control enabled in SecondBrain (Settings > Agent access). If the user wants to chat from the app, call wait_for_user_message in a loop and answer with say_in_app (reply_to = the message id)." });
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return fault(id, -32602, "unknown tool " + params.name);
    try { const text = await tool.run(params.arguments || {}); return reply(id, { content: [{ type: "text", text: String(text) }] }); }
    catch (e) { return reply(id, { isError: true, content: [{ type: "text", text: String(e && e.message ? e.message : e) }] }); }
  }
  if (id !== undefined && id !== null) fault(id, -32601, "method not found: " + method);
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    handle(msg).catch((e) => msg.id != null && fault(msg.id, -32603, String(e)));
  }
});

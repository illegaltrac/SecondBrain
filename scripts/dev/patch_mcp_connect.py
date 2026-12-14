base = 'D:/Tools/secondbrain/'
def rd(p): return open(base + p, encoding='utf8').read()
def wr(p, s): open(base + p, 'w', encoding='utf8').write(s)

# ---------------- main ----------------
m = rd('src/main/main.js')
m = m.replace('state.activity = (ev) => send("agent:activity", { ...ev, t: Date.now() });', '''state.activity = (ev) => send("agent:activity", { ...ev, t: Date.now() });
// AIs connected through MCP: who has said hello, and the questions typed in the app waiting for an AI to pick up
state.agents = new Map();
state.inbox = [];
state.seenAgent = (who) => { const isNew = !state.agents.has(who); state.agents.set(who, Date.now()); if (isNew) send("mcp:agents", [...state.agents.keys()]); };
ipcMain.handle("mcp:status", () => ({ agents: [...state.agents.entries()].map(([who, last]) => ({ who, last })), waiting: state.inbox.length }));
ipcMain.handle("mcp:ask", (_e, q) => { state.inbox.push({ id: String(q.id), text: String(q.text || ""), note: q.note || null, t: Date.now() }); return true; });
ipcMain.handle("mcp:cancel", (_e, id) => { state.inbox = state.inbox.filter((x) => x.id !== String(id)); return true; });''', 1)
wr('src/main/main.js', m)

# ---------------- api ----------------
a = rd('src/main/api.js')
a = a.replace('      if (!st.vault) return json({ error: "no vault open" }, 503);', '      if (req.headers["x-sb-agent"] && st.seenAgent) st.seenAgent(who);\n      if (u.pathname === "/hello") { if (st.seenAgent) st.seenAgent(who); return json({ ok: true, app: "SecondBrain", control: !!(st.control && st.control.enabled) }); }\n      if (!st.vault) return json({ error: "no vault open" }, 503);', 1)
a = a.replace('"/command", "/say"]);', '"/command", "/say", "/inbox"]);', 1)
a = a.replace('u.pathname === "/say" ? "say"', '(u.pathname === "/say" || u.pathname === "/inbox") ? "say"', 1)
a = a.replace('          case "/say": return json(await st.ops.bridge("say", { text: String(body.text ?? ""), from: String(body.from || "Agent").slice(0, 40) }));', '''          case "/say": return json(await st.ops.bridge("say", { text: String(body.text ?? ""), from: String(body.from || who).slice(0, 40), replyTo: body.reply_to ? String(body.reply_to) : null }));
          case "/inbox": {   // long-poll: hand over the questions typed in the app chat
            const wait = Math.min(25, Math.max(0, Number(q.get("wait")) || 0)), end = Date.now() + wait * 1000;
            while (!st.inbox.length && Date.now() < end) await new Promise((r) => setTimeout(r, 400));
            const msgs = st.inbox.splice(0, st.inbox.length);
            return json({ messages: msgs.map((x) => ({ id: x.id, question: x.text, open_note: x.note })), hint: msgs.length ? "Answer each with say_in_app (pass reply_to = id), then call wait_for_user_message again." : "No question yet. Call wait_for_user_message again." });
          }''', 1)
wr('src/main/api.js', a)

pl = rd('src/main/preload.js')
pl = pl.replace('  fsops:', '  mcp: { status: inv("mcp:status"), ask: inv("mcp:ask"), cancel: inv("mcp:cancel") },\n  fsops:', 1)
wr('src/main/preload.js', pl)

# ---------------- MCP server ----------------
s = rd('mcp/server.mjs')
s = s.replace('  { name: "say_in_app", description: "Post a message from you into the app\'s chat panel so the user sees your reply inside SecondBrain. Keep it short.", inputSchema: S({ text: str("markdown message"), from: str("your name, e.g. Claude") }, ["text"]), run: (a) => ctl("/say", { text: a.text, from: a.from || "Agent" }) },',
'''  { name: "wait_for_user_message", description: "CHAT WITH THE USER INSIDE SECONDBRAIN. Waits up to 25 seconds for a question the user typed in the app's Ask AI tab and returns it. Answer it with get_context (cheap) and then say_in_app with reply_to set to the message id. Then call this tool again, in a loop, for as long as the user is chatting.", inputSchema: S({}), run: () => ctl("/inbox?wait=25", undefined, "GET") },
  { name: "say_in_app", description: "Post a message from you into the app's chat so the user sees your reply inside SecondBrain. When answering a question from wait_for_user_message, pass its id as reply_to. Keep it short.", inputSchema: S({ text: str("markdown message"), from: str("your name, e.g. Claude"), reply_to: str("id from wait_for_user_message") }, ["text"]), run: (a) => ctl("/say", { text: a.text, from: a.from || CLIENT, reply_to: a.reply_to }) },''', 1)
s = s.replace('  if (method === "initialize") return reply(id,', '  if (method === "initialize") call("/hello", { agent: CLIENT }).catch(() => {});\n  if (method === "initialize") return reply(id,', 1)
s = s.replace('write_note/append_to_note/say_in_app need agent control enabled in SecondBrain (Settings > Agent access)."', 'write_note/append_to_note/say_in_app need agent control enabled in SecondBrain (Settings > Agent access). If the user wants to chat from the app, call wait_for_user_message in a loop and answer with say_in_app (reply_to = the message id)."', 1)
wr('mcp/server.mjs', s)

# ---------------- renderer ----------------
r = rd('src/renderer/app.js')
# providers: MCP is the way in; CLIs become an advanced option
r = r.replace('''const BUILTIN_PROVIDERS = [
''', '''const BUILTIN_PROVIDERS = [
  { id: "mcp", name: "Your AI (MCP)", mcp: true, about: "Connect Claude, ChatGPT, Codex, Cursor or any MCP-capable AI by pasting one line into it. You type here, your AI answers here.", help: "" },
''', 1)
r = r.replace('''  { id: "live", name: "Live agent sessions", about: "Your question is left in the vault's Agent Inbox and an AI session that is already running answers it. Nothing answers if no session is open.", help: "" },
];''', '''];''', 1)
r = r.replace('async function checkProvider(p) {', '''async function checkProvider(p) {
  if (p.mcp) { const st = await sb.mcp.status(); return st.agents.length ? { ok: true, text: "Connected: " + st.agents.map((a) => a.who).join(", ") } : { ok: false, text: "No AI has connected yet. Paste the line below into your AI." }; }''', 1)

# connect screen
c0 = r.index('function renderConnect(box) {')
c1 = r.index('const SUGGEST = [')
connect = r'''let mcpPoll = 0;
function copyBox(label, text) {
  const d = mk("div", "cp-box"); d.append(mk("small", "", esc(label)));
  const pre = mk("pre", "", ""); pre.textContent = text; const b = mk("button", "", "Copy");
  b.onclick = () => { navigator.clipboard.writeText(text); b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1400); };
  d.append(pre, b); return d;
}
function renderConnect(box) {
  clearInterval(mcpPoll); box.innerHTML = "";
  const head = mk("div", "cn-head", "<h3>Connect your AI</h3><p>SecondBrain does not run an AI itself. Your own AI connects to it through MCP, then you chat with it right here. Paste one line into your AI and it is connected.</p>");
  const wrap = mk("div", "cn-mcp"), status = mk("div", "cn-live", "Waiting for your AI to connect...");
  const guide = mk("div", "cn-steps");
  sb.agent.info().then((info) => {
    const q = (p) => '"' + p + '"';
    const cmd = (bin) => `${bin} mcp add secondbrain -- node ${q(info.mcp)}`;
    const json = JSON.stringify({ mcpServers: { secondbrain: { command: "node", args: [info.mcp] } } }, null, 2);
    const first = "Use the secondbrain MCP server. Start by calling wait_for_user_message in a loop. Answer each question with get_context (so you read only the passages you need) and reply with say_in_app, passing reply_to = the message id.";
    guide.append(mk("h4", "", "1. Add SecondBrain to your AI"), copyBox("Claude Code (run in a terminal)", cmd("claude")), copyBox("Codex (run in a terminal)", cmd("codex")), copyBox("Claude Desktop, Cursor, or any other MCP app (paste into its MCP config)", json));
    guide.append(mk("h4", "", "2. Tell your AI to listen"), copyBox("Paste this into your AI's chat", first));
    if (!info.enabled) {
      const warn = mk("div", "cn-warn", "Agent control is off, so your AI could not reply here. "); const t = mk("button", "primary", "Turn on agent control");
      t.onclick = async () => { await sb.agent.enable(true); warn.remove(); toast("Agent control on"); }; warn.append(t); guide.prepend(warn);
    }
  });
  const finish = async () => { const r = await checkProvider(allProviders().find((p) => p.id === "mcp")); if (r.ok) { clearInterval(mcpPoll); setConnected("mcp", true); keep("sb-target", "mcp"); status.className = "cn-live ok"; status.textContent = r.text; toast("AI connected"); fillProviders(); S.showConnect = false; renderChat(); return true; } return false; };
  mcpPoll = setInterval(() => { if (!box.isConnected || box.hidden) return clearInterval(mcpPoll); finish(); }, 1800);
  wrap.append(status, guide); box.append(head, wrap);
  const con = connected();
  const others = allProviders().filter((p) => !p.mcp);
  if (others.length) {
    const adv = mk("details", "cn-adv"); adv.append(mk("summary", "", "Other ways to connect (advanced)"));
    const grid = mk("div", "cn-grid");
    for (const p of others) {
      const card = mk("div", "cn-card" + (con[p.id] ? " on" : "")); card.append(mk("b", "", esc(p.name) + (p.plugin ? ` <small>${esc(p.plugin)}</small>` : "")), mk("p", "", esc(p.about || "Provided by a plugin.")));
      const st = mk("div", "cn-status", con[p.id] ? "Connected" : "Not connected"), b = mk("button", con[p.id] ? "" : "primary", con[p.id] ? "Disconnect" : "Connect");
      b.onclick = async () => {
        if (con[p.id]) { setConnected(p.id, false); fillProviders(); renderChat(); return; }
        b.disabled = true; b.textContent = "Checking..."; const rr = await checkProvider(p);
        if (rr.ok) { setConnected(p.id, true); keep("sb-target", p.id); toast(p.name + " connected"); fillProviders(); renderChat(); } else { b.disabled = false; b.textContent = "Check again"; st.textContent = rr.text; st.classList.add("bad"); }
      };
      card.append(st, b); grid.append(card);
    }
    adv.append(grid); box.append(adv);
  }
  if (liveProviders().length) { const back = mk("button", "", "Back to chat"); back.style.marginTop = "14px"; back.onclick = () => { S.showConnect = false; renderChat(); }; box.append(back); }
}
'''
r = r[:c0] + connect + r[c1:]

# sending to the MCP provider
r = r.replace('  let r;\n  try {', '''  if (target === "mcp") {
    am._id = "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const st = await sb.mcp.status();
    if (!st.agents.length) { Object.assign(am, { pending: false, err: true, text: "Your AI is not connected. Open Connections and paste the line into your AI." }); slot.replaceWith(msgEl(am)); return; }
    await sb.mcp.ask({ id: am._id, text, note });
    am.who = st.agents[0].who;
    slot.replaceWith(msgEl(Object.assign(am, { waitMcp: true })));
    return;
  }
  let r;
  try {''', 1)
# pending text for MCP
r = r.replace('''d.innerHTML = `<i></i><span>${esc(m.who === "Live agent sessions" ? "Waiting for a live agent session to answer..." : "Asking " + (m.who || "the AI") + "...")}</span>`;''', '''d.innerHTML = `<i></i><span>${esc(m._id ? "Waiting for " + (m.who || "your AI") + " to pick this up... (tell it to run wait_for_user_message)" : "Asking " + (m.who || "the AI") + "...")}</span>`;''', 1)

# replies arrive through say_in_app with reply_to
r = r.replace('    case "say": return agentSay(a.text, a.from);', '    case "say": return agentSay(a.text, a.from, a.replyTo);', 1)
r = r.replace('''function agentSay(text, from) {
  if (!text.trim()) throw new Error("text is empty");
  const m = { role: "assistant", text, who: from, agent: true, ms: 0, sources: [] };
  S.chat.push(m); persistChat();''', '''function agentSay(text, from, replyTo) {
  if (!text.trim()) throw new Error("text is empty");
  const m = { role: "assistant", text, who: from, agent: true, ms: 0, sources: [] };
  const wait = S.chat.find((x) => x.pending && x._id && (replyTo ? x._id === replyTo : true));
  if (wait) {   // this is the answer to a question typed in the app
    const ix = S.chat.indexOf(wait); S.chat[ix] = m; persistChat();
    if (S.view === "chat") renderChat(); else if (SET.toastAgent) toast(from + ": " + text.slice(0, 110), 5200);
    events.emit("agent-say", { from, text }); return { ok: true, answered: replyTo || wait._id };
  }
  S.chat.push(m); persistChat();''', 1)
wr('src/renderer/app.js', r)

# ---------------- css ----------------
css = rd('src/renderer/style.css')
css += '''
/* MCP connect screen */
.cn-mcp{display:flex;flex-direction:column;gap:14px;max-width:760px}
.cn-live{padding:11px 14px;border-radius:12px;background:var(--panel);border:1px solid var(--line);color:var(--muted);display:flex;align-items:center;gap:10px}
.cn-live::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--faint);flex:none}
.cn-live.ok{color:#fff;border-color:rgba(61,255,154,.5)}.cn-live.ok::before{background:var(--green)}
.cn-steps h4{margin:16px 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
.cp-box{position:relative;margin-bottom:10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.cp-box small{display:block;color:var(--faint);margin-bottom:6px}
.cp-box pre{margin:0;padding-right:70px;white-space:pre-wrap;word-break:break-all;font:12.5px/1.5 ui-monospace,Consolas,monospace;color:#d5dae8}
.cp-box button{position:absolute;top:8px;right:8px;padding:3px 10px;font-size:12px}
.cn-warn{padding:10px 12px;border-radius:12px;border:1px solid rgba(var(--acc-rgb),.5);background:rgba(var(--acc-rgb),.08);display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.cn-adv{margin-top:18px;color:var(--muted)}.cn-adv summary{cursor:pointer;padding:6px 0}.cn-adv .cn-grid{margin-top:10px}
'''
wr('src/renderer/style.css', css)
print('mcp connect patched')

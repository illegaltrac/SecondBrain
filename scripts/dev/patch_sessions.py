base = 'D:/Tools/secondbrain/src/'
def rd(p): return open(base + p, encoding='utf8').read()
def wr(p, s): open(base + p, 'w', encoding='utf8').write(s)

# ---------- main: questions can be addressed to one AI ----------
m = rd('main/main.js')
m = m.replace('const item = { id: String(q.id), text: String(q.text || ""), note: q.note || null, t: Date.now() };', 'const item = { id: String(q.id), text: String(q.text || ""), note: q.note || null, to: q.to ? String(q.to) : null, t: Date.now() };', 1)
m = m.replace('  if (Date.now() - state.lastPoll < 32000) return;               // a connected AI is listening and will take it', '  if (Date.now() - state.lastPoll < 32000) return;               // a connected AI is listening and will take it\n  if (q.to && !/claude/i.test(q.to)) return;                      // addressed to another AI: only that AI answers', 1)
wr('main/main.js', m)

a = rd('main/api.js')
a = a.replace('            while (!st.inbox.length && Date.now() < end) { await new Promise((r) => setTimeout(r, 400)); st.lastPoll = Date.now(); }\n            const msgs = st.inbox.splice(0, st.inbox.length);',
 '            const mine = () => st.inbox.filter((x) => !x.to || x.to === who);\n            while (!mine().length && Date.now() < end) { await new Promise((r) => setTimeout(r, 400)); st.lastPoll = Date.now(); }\n            const msgs = mine(); st.inbox = st.inbox.filter((x) => !msgs.includes(x));', 1)
wr('main/api.js', a)

# ---------- renderer ----------
h = rd('renderer/index.html')
h = h.replace('<div id="chat">\n        <div id="chat-head">', '<div id="chat">\n        <div id="chat-sessions"></div>\n        <div id="chat-head">', 1)
h = h.replace('<div class="ctl"><select id="chat-target"></select>', '<div class="ctl"><label class="chk">AI <select id="chat-ai"></select></label><select id="chat-target" hidden></select>', 1)
wr('renderer/index.html', h)

r = rd('renderer/app.js')
# session store replaces the single chat array (S.chat stays the active session's messages)
r = r.replace('const S = { vault: null,', 'const S = { sid: "", sessions: [], vault: null,', 1)
r = r.replace('chat: store("sb-chat", []).filter((m) => !m.pending), busy', 'busy', 1)
r = r.replace('const persistChat = () => keep("sb-chat", S.chat.filter((m) => !m.pending).slice(-40));', r'''// ---- chat sessions: several conversations, each answered by its own AI (or any connected one) ----
(() => {
  const saved = store("sb-chats", null), old = store("sb-chat", []).filter((m) => !m.pending);
  S.sessions = saved && saved.sessions && saved.sessions.length ? saved.sessions.map((s) => ({ ...s, msgs: (s.msgs || []).filter((m) => !m.pending) })) : [{ id: "s1", name: "Chat 1", ai: "auto", msgs: old }];
  S.sid = saved && S.sessions.some((s) => s.id === saved.sid) ? saved.sid : S.sessions[0].id;
  Object.defineProperty(S, "chat", { get() { return curSession().msgs; }, set(v) { curSession().msgs = v; } });
})();
function curSession() { return S.sessions.find((s) => s.id === S.sid) || S.sessions[0]; }
const persistChat = () => keep("sb-chats", { sid: S.sid, sessions: S.sessions.map((s) => ({ id: s.id, name: s.name, ai: s.ai, msgs: s.msgs.filter((m) => !m.pending).slice(-40) })) });
function newSession() {
  const n = Math.max(0, ...S.sessions.map((s) => Number(s.id.slice(1)) || 0)) + 1;
  S.sessions.push({ id: "s" + n, name: "Chat " + (S.sessions.length + 1), ai: curSession().ai, msgs: [] }); S.sid = "s" + n; persistChat(); renderChat();
}
function closeSession(id) {
  if (S.sessions.length < 2) return; const i = S.sessions.findIndex((s) => s.id === id);
  if (S.sessions[i].msgs.length && !confirm("Close \"" + S.sessions[i].name + "\" and delete its messages?")) return;
  S.sessions.splice(i, 1); if (S.sid === id) S.sid = S.sessions[Math.max(0, i - 1)].id; persistChat(); renderChat();
}
async function renderSessionBar() {
  const bar = $("#chat-sessions"); bar.innerHTML = "";
  for (const s of S.sessions) {
    const t = mk("div", "cs-tab" + (s.id === S.sid ? " on" : "") + (s.unread ? " unread" : ""), `<span>${esc(s.name)}</span>${S.sessions.length > 1 ? '<i class="x">&times;</i>' : ""}`);
    t.title = (s.ai === "auto" ? "Any connected AI" : s.ai) + " (double-click to rename)";
    t.onclick = (e) => { if (e.target.classList.contains("x")) return closeSession(s.id); s.unread = false; S.sid = s.id; persistChat(); renderChat(); };
    t.ondblclick = async () => { const n = await askText({ title: "Rename chat", value: s.name, ok: "Rename" }); if (n) { s.name = n.slice(0, 30); persistChat(); renderSessionBar(); } };
    bar.append(t);
  }
  const add = mk("button", "cs-add", "+"); add.title = "New chat"; add.onclick = newSession; bar.append(add);
  // who answers this chat: any connected AI, or one of the AIs that have connected
  const sel = $("#chat-ai"), st = await sb.mcp.status(), names = st.agents.map((a) => a.who), cur = curSession();
  sel.innerHTML = ""; for (const [v, l] of [["auto", "Any connected AI"], ...names.map((n) => [n, n])]) { const o = mk("option"); o.value = v; o.textContent = l; sel.append(o); }
  if (cur.ai !== "auto" && !names.includes(cur.ai)) { const o = mk("option"); o.value = cur.ai; o.textContent = cur.ai + " (not connected)"; sel.append(o); }
  sel.value = cur.ai; sel.onchange = () => { cur.ai = sel.value; persistChat(); renderSessionBar(); };
}
sb.on("mcp:agents", () => { if (S.view === "chat") renderSessionBar(); });''', 1)
r = r.replace('function renderChat() {\n', 'function renderChat() {\n  renderSessionBar();\n', 1)
r = r.replace('$("#chat-clear").onclick = () => { S.chat = []; keep("sb-chat", []); renderChat(); };', '$("#chat-clear").onclick = () => { S.chat = []; persistChat(); renderChat(); };', 1)

# sending: address the question to this session's AI
r = r.replace('''    const st = await sb.mcp.status();
    if (!st.agents.length) {''', '''    const st = await sb.mcp.status(), ses = curSession(), want = ses.ai !== "auto" ? ses.ai : null;
    if (want && !st.agents.some((a) => a.who === want)) { Object.assign(am, { pending: false, err: true, text: want + " is not connected right now. Pick another AI at the top, or connect it in Connections." }); slot.replaceWith(msgEl(am)); return; }
    if (!st.agents.length) {''', 1)
r = r.replace('    await sb.mcp.ask({ id: am._id, text, note });\n    am.who = st.agents[0].who;', '    await sb.mcp.ask({ id: am._id, text, note, to: want });\n    am.who = want || st.agents[0].who;', 1)

# replies find their question in whichever chat asked it
old = r[r.index('  const wait = S.chat.find('):r.index('  S.chat.push(m); persistChat();\n  if (S.view === "chat")')]
new = '''  let wait = null, home = null;
  for (const s of S.sessions) { const w = s.msgs.find((x) => x.pending && x._id && (replyTo ? x._id === replyTo : true)); if (w) { wait = w; home = s; break; } }
  if (wait) {   // this is the answer to a question typed in the app
    home.msgs[home.msgs.indexOf(wait)] = m; if (home.id !== S.sid) home.unread = true; persistChat();
    if (S.view === "chat") { if (home.id === S.sid) renderChat(); else renderSessionBar(); } else if (SET.toastAgent) toast(from + ": " + text.slice(0, 110), 5200);
    events.emit("agent-say", { from, text }); return { ok: true, answered: replyTo || wait._id };
  }
'''
r = r.replace(old, new, 1)
wr('renderer/app.js', r)

c = rd('renderer/style.css')
c += '''
/* chat sessions */
#chat-sessions{display:flex;align-items:center;gap:6px;padding:10px 2px 0;overflow-x:auto}
.cs-tab{display:flex;align-items:center;gap:8px;padding:6px 12px;border-radius:12px 12px 0 0;background:var(--panel);border:1px solid var(--line);border-bottom:0;color:var(--muted);cursor:pointer;white-space:nowrap;position:relative;transition:background .15s,color .15s}
.cs-tab:hover{background:var(--panel2);color:var(--text)}
.cs-tab.on{background:var(--panel2);color:#fff;box-shadow:inset 0 2px 0 var(--acc)}
.cs-tab.unread::after{content:"";width:7px;height:7px;border-radius:50%;background:var(--acc)}
.cs-tab .x{font-style:normal;opacity:.5}.cs-tab .x:hover{opacity:1}
.cs-add{width:30px;height:30px;padding:0;border-radius:9px;background:none;border:0;color:var(--muted);font-size:19px;line-height:1}
.cs-add:hover{background:rgba(255,255,255,.07);color:#fff;transform:none;box-shadow:none}
#chat-ai{margin-left:6px;padding:4px 8px}
'''
wr('renderer/style.css', c)
print('sessions patched')

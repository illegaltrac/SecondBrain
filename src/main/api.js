"use strict";
// Local API on 127.0.0.1 for scripts and AI agents (docs/AGENT-API.md).
// Built to save tokens: compact map, ranked passages inside a token budget, single sections, and no resending of notes an
// agent already received. Every answer is measured (see tokens.js) and shown in the app.
//  - READ endpoints are open to local processes (a Host-header check blocks web pages and DNS rebinding).
//  - CONTROL endpoints (write, open, run commands, speak in the chat) need the agent token from <userData>/agent-token,
//    and can be switched off in Settings > Agent access.
const http = require("http");
const fs = require("fs");
const path = require("path");
const S = require("./search");
const { est } = require("./tokens");

const DEFAULT_PORT = 48620;
const MAX_BODY = 4 * 1024 * 1024;
const sessions = new Map(); // "agent|session" -> Map(path -> mtime) of notes already sent

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(new Error("body must be JSON")); } });
    req.on("error", reject);
  });
}

function startApi(getState, port = Number(process.env.SB_PORT) || DEFAULT_PORT) {
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    const q = u.searchParams;
    const json = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(o)); };
    const text = (s) => { res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); res.end(s); };
    try {
      const host = String(req.headers.host || "").split(":")[0];
      if (host !== "127.0.0.1" && host !== "localhost") return json({ error: "bad host" }, 403);
      const st = getState();
      const cfg = st.settings || {};
      const hid = (cfg.hiddenFolders || []).map((s) => String(s).replace(/^\/+|\/+$/g, "")).filter(Boolean);
      const hidden = (p) => hid.some((h) => p === h || String(p).startsWith(h + "/"));
      const notes = hid.length ? st.notes.filter((n) => !hidden(n.path)) : st.notes;
      const who = String(req.headers["x-sb-agent"] || "Agent").slice(0, 40);
      const act = (kind, paths, extra) => st.activity && st.activity({ kind, who, paths: paths.filter(Boolean).slice(0, 12), ...extra });
      // measure: served = what we return, naive = what opening the matching notes whole would have cost
      const rec = (served, naive) => st.stats && st.stats.record({ who, served, naive });
      const sizeTok = (p) => { const n = st.notes && st.notes.find((x) => x.path === p); return n ? Math.ceil((n.size || 0) / 4) : 0; };
      if (req.headers["x-sb-agent"] && st.seenAgent) st.seenAgent(who);
      if (u.pathname === "/hello") { if (st.seenAgent) st.seenAgent(who); return json({ ok: true, app: "SecondBrain", control: !!(st.control && st.control.enabled) }); }
      if (!st.vault) return json({ error: "no vault open" }, 503);
      if (!st.notes.length && st.indexing && st.whenReady && u.pathname !== "/status") await Promise.race([st.whenReady(), new Promise((r) => setTimeout(r, 20000))]);
      const n = Math.min(200, Math.max(1, Number(q.get("n")) || 20));
      const wantText = q.get("format") === "text";
      const sessKey = who + "|" + (req.headers["x-sb-session"] || q.get("session") || "default");
      if (!sessions.has(sessKey)) sessions.set(sessKey, new Map());
      if (sessions.size > 200) sessions.delete(sessions.keys().next().value);

      // ---- read ----
      switch (u.pathname) {
        case "/status": return json({ app: "SecondBrain", vault: st.vault, notes: st.notes.length, indexing: st.indexing, lastIndexMs: st.lastIndexMs, links: Object.values(st.links).reduce((a, o) => a + Object.keys(o).length, 0), control: !!(st.control && st.control.enabled) });
        case "/stats": return json(st.stats ? st.stats.snapshot() : {});
        case "/map": { const m = S.vaultMap(notes, st.links, st.inbound, path.basename(st.vault)); rec(est(m.text), m.naive); act("read", []); return text(m.text); }
        case "/search": {
          const r = S.search(notes, st.vault, q.get("q") || "", n);
          const slim = r.map((h) => ({ path: h.path, snip: (h.snip || "").slice(0, 110) }));
          const out = wantText ? slim.map((h) => `${h.path} | ${h.snip}`).join("\n") : JSON.stringify(slim);
          rec(est(out), r.slice(0, 5).reduce((a, h) => a + sizeTok(h.path), 0));
          act("search", r.slice(0, 8).map((h) => h.path), { q: q.get("q") });
          return wantText ? text(out) : (res.writeHead(200, { "content-type": "application/json; charset=utf-8" }), res.end(out));
        }
        case "/context": {
          const maxTokens = Math.min(12000, Math.max(300, Number(q.get("max_tokens")) || Number(cfg.defaultContextTokens) || 2500));
          const c = S.contextBlock(notes, st.vault, q.get("q") || "", Math.min(n, 12), undefined, { maxTokens, seen: cfg.dedupe === false ? undefined : sessions.get(sessKey) });
          rec(c.served, c.naive); act("read", c.paths, { q: q.get("q") });
          return text(c.text);
        }
        case "/outline": {
          const hit = S.resolveNote(notes, q.get("path") || q.get("name") || "");
          if (!hit) return json({ error: "note not found" }, 404);
          const full = fs.readFileSync(path.join(st.vault, hit.path), "utf8");
          const o = S.outlineOf(full);
          const out = `${hit.path} (~${est(full)} tokens)\n` + (o.length ? o.map((h) => `${"  ".repeat(h.level - 1)}${h.title}  [line ${h.line}, ~${h.tokens} tok]`).join("\n") : "(no headings: read it with max_tokens)");
          rec(est(out), est(full)); act("read", [hit.path]);
          return text(out);
        }
        case "/note": {
          const hit = S.resolveNote(notes, q.get("path") || q.get("name") || "");
          if (!hit) return json({ error: "note not found" }, 404);
          const full = fs.readFileSync(path.join(st.vault, hit.path), "utf8");
          let out = full; const section = q.get("section"), maxTok = Number(q.get("max_tokens")) || 0;
          if (section) { const sec = S.sectionOf(full, section); if (sec == null) return json({ error: `section "${section}" not found. Use /outline?path= to list headings.` }, 404); out = sec; }
          if (maxTok && est(out) > maxTok) out = out.slice(0, maxTok * 4) + `\n\n[truncated: ${est(out) - maxTok} more tokens. Use section=<heading> or /outline to read the rest in parts]`;
          rec(est(out), est(full)); act("read", [hit.path]);
          return text(out);
        }
        case "/backlinks": {
          const hit = S.resolveNote(notes, q.get("path") || "");
          const bl = (hit ? S.backlinks(st.inbound, st.vault, hit.path) : []).filter((b) => !hidden(b.path));
          const out = wantText ? bl.map((b) => `${b.path} | ${(b.ctx || "").slice(0, 120)}`).join("\n") : JSON.stringify(bl.map((b) => ({ path: b.path, ctx: (b.ctx || "").slice(0, 120) })));
          rec(est(out), (hit ? sizeTok(hit.path) : 0) + bl.slice(0, 5).reduce((a, b) => a + sizeTok(b.path), 0));
          if (hit) act("read", [hit.path, ...bl.slice(0, 5).map((x) => x.path)]);
          return wantText ? text(out) : (res.writeHead(200, { "content-type": "application/json; charset=utf-8" }), res.end(out));
        }
        case "/links": { const hit = S.resolveNote(notes, q.get("path") || ""); return json(hit ? Object.keys(st.links[hit.path] || {}) : []); }
        case "/recent": { const r = [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, n).map((x) => ({ path: x.path, title: x.title, mtime: x.mtime })); rec(est(JSON.stringify(r)), 0); return json(r); }
        case "/reindex": st.reindex(q.get("full") === "1"); return json({ ok: true });
      }

      // ---- control (token) ----
      const control = new Set(["/state", "/commands", "/write", "/append", "/replace", "/open", "/view", "/command", "/say", "/inbox"]);
      if (control.has(u.pathname)) {
        if (!st.control || !st.control.enabled) return json({ error: "agent control is switched off in SecondBrain (Settings > Agent access)" }, 403);
        const tok = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || req.headers["x-sb-token"] || "";
        if (!tok || tok !== st.control.token) return json({ error: "missing or wrong token. Read it from the agent-token file (see docs/AGENT-API.md)" }, 401);
        const perms = Object.assign({ write: true, drive: true, say: true }, cfg.agentPerms);
        const cat = ["/write", "/append", "/replace"].includes(u.pathname) ? "write" : (u.pathname === "/say" || u.pathname === "/inbox") ? "say" : "drive";
        if (!perms[cat]) return json({ error: `agents are not allowed to ${cat === "write" ? "write notes" : cat === "say" ? "post in the chat" : "control the app"} (Settings > Agent access)` }, 403);
        const body = req.method === "POST" ? await readBody(req) : {};
        if (cat === "write" && hidden(String(body.path || "").split("\\").join("/"))) return json({ error: "that folder is hidden from agents" }, 403);
        switch (u.pathname) {
          case "/state": return json(await st.ops.bridge("state"));
          case "/commands": return json(await st.ops.bridge("commands"));
          case "/write": { const r = await st.ops.write(body.path, String(body.text ?? ""), body.overwrite !== false); act("write", [r.path]); return json(r); }
          case "/append": { const r = await st.ops.append(body.path, String(body.text ?? "")); act("write", [r.path]); return json(r); }
          case "/replace": { const r = await st.ops.replace(body.path, String(body.find ?? ""), String(body.replace ?? "")); act("write", [r.path]); return json(r); }
          case "/open": return json(await st.ops.bridge("open", { path: body.path }));
          case "/view": return json(await st.ops.bridge("view", { view: body.view }));
          case "/command": return json(await st.ops.bridge("command", { id: body.id }));
          case "/say": if (st.askDone) st.askDone(body.reply_to);
            return json(await st.ops.bridge("say", { text: String(body.text ?? ""), from: String(body.from || who).slice(0, 40), replyTo: body.reply_to ? String(body.reply_to) : null }));
          case "/inbox": {   // long-poll: hand over the questions typed in the app chat
            const wait = Math.min(25, Math.max(0, Number(q.get("wait")) || 0)), end = Date.now() + wait * 1000;
            st.lastPoll = Date.now();
            const mine = () => st.inbox.filter((x) => !x.to || x.to === who);
            while (!mine().length && Date.now() < end) { await new Promise((r) => setTimeout(r, 400)); st.lastPoll = Date.now(); }
            const msgs = mine(); st.inbox = st.inbox.filter((x) => !msgs.includes(x));
            return json({ messages: msgs.map((x) => ({ id: x.id, question: x.text, open_note: x.note })), hint: msgs.length ? "Answer each with say_in_app (pass reply_to = id), then call wait_for_user_message again." : "No question yet. Call wait_for_user_message again." });
          }
        }
      }
      return json({ error: "unknown endpoint", read: ["/map", "/context?q=&max_tokens=", "/search?q=&format=text", "/outline?path=", "/note?path=&section=&max_tokens=", "/backlinks?path=", "/recent?n=", "/stats", "/status", "/reindex"], control: [...control] }, 404);
    } catch (e) { json({ error: String(e && e.message ? e.message : e) }, 500); }
  });
  server.on("error", () => { /* port busy: another instance owns it */ });
  server.listen(port, "127.0.0.1");
  return server;
}

module.exports = { startApi, DEFAULT_PORT };

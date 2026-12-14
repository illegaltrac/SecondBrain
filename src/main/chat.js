"use strict";
// Built-in AI chat providers. Each one gets the question plus the most relevant notes as context.
// More providers can be added by plugins in the renderer (see docs/PLUGINS.md, api.chat.registerProvider).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { contextBlock } = require("./search");

const SYSTEM = "You are the assistant inside SecondBrain, a markdown vault app. Answer from the vault notes given as CONTEXT and name the notes you used as [[Note Title]]. Be concise and concrete. If the notes do not contain the answer, say so plainly instead of guessing.";

function runCli(cmd, args, input, cwd, timeoutMs = 280000) {
  return new Promise((resolve) => {
    const quote = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const child = spawn(cmd, args.map(quote), { cwd, shell: true, windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    try { child.stdin.write(input); child.stdin.end(); } catch { /* ignore */ }
  });
}

async function chat(state, { target, prompt, notePath, edits }) {
  const t0 = Date.now();
  const root = state.vault;
  const ctx = contextBlock(state.notes, root, prompt, 6, notePath, { maxTokens: 2500 });
  if (state.stats) state.stats.record({ who: "In-app chat", served: ctx.served, naive: ctx.naive });
  const full = `${SYSTEM}\n\nCONTEXT (vault notes):\n${ctx.text}\n\nQUESTION:\n${prompt}\n`;
  const done = (ok, text) => ({ ok, text, ms: Date.now() - t0, sources: ctx.paths });

  if (target === "codex") {
    const tmp = path.join(os.tmpdir(), "sb-codex-" + Date.now() + ".txt");
    const r = await runCli("codex", ["exec", "--skip-git-repo-check", "--ephemeral", "--color", "never", "-s", edits ? "workspace-write" : "read-only", "-o", tmp, "-C", root, "-"], full, root);
    let text = "";
    try { text = fs.readFileSync(tmp, "utf8").trim(); fs.unlinkSync(tmp); } catch { /* no output file */ }
    return text ? done(true, text) : done(false, (r.err || r.out || "Codex returned nothing. Is the codex CLI installed and logged in?").slice(-700));
  }
  if (target === "claude") {
    const r = await runCli("claude", ["-p", "--output-format", "text", "--tools", "", "--setting-sources", ""], full, root);
    const text = (r.out || "").trim();
    if (text && r.code === 0) return done(true, text);
    const msg = (r.err || r.out || "Claude returned nothing. Is the claude CLI installed?").slice(-700);
    return done(false, msg + (/login|auth/i.test(r.err + r.out) ? "\n\nRun `claude auth login` once in a terminal." : ""));
  }
  if (target === "live") {
    // Leave the question in <vault>/_Agent Inbox/Inbox.md; a running agent session answers in Replies.md.
    const dir = path.join(root, "_Agent Inbox");
    fs.mkdirSync(dir, { recursive: true });
    const id = Date.now().toString(36);
    fs.appendFileSync(path.join(dir, "Inbox.md"), `\n- [ ] id:${id} to:claude-sessions | ${prompt.replace(/\s+/g, " ")}${notePath ? ` (open note: [[${notePath.replace(/\.md$/i, "")}]])` : ""}\n`);
    const deadline = Date.now() + 12 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const txt = fs.readFileSync(path.join(dir, "Replies.md"), "utf8");
        const i = txt.indexOf("## reply to " + id);
        if (i >= 0) { const rest = txt.slice(i), nx = rest.indexOf("\n## ", 5), block = (nx > 0 ? rest.slice(0, nx) : rest).trim(); return done(true, block.split("\n").slice(1).join("\n").trim() || block); }
      } catch { /* no reply yet */ }
    }
    return done(false, "No live session answered within 12 minutes. The message stays in _Agent Inbox/Inbox.md.");
  }
  return done(false, `Unknown provider: ${target}`);
}

/** Context only (for renderer-side provider plugins that call their own API). */
function context(state, prompt, notePath) { return contextBlock(state.notes, state.vault, prompt, 6, notePath); }

module.exports = { chat, context, runCli, SYSTEM };

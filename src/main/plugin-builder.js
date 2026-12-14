"use strict";
// "Ask your AI to make a plugin": builds a prompt from docs/PLUGINS.md, runs the chosen AI CLI, and saves the result as a
// user plugin (switched OFF so you can read the code first). The same prompt can be copied into any other AI.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runCli } = require("./chat");
const { ID_RE } = require("./plugins");

function promptFor(rootDir, description) {
  let docs = "";
  try { docs = fs.readFileSync(path.join(rootDir, "docs", "PLUGINS.md"), "utf8"); } catch { docs = "(plugin docs missing)"; }
  return `You write plugins for SecondBrain, a markdown vault desktop app. Read the plugin API below, then write the plugin the user describes.

OUTPUT FORMAT (strict): reply with exactly two fenced code blocks and nothing else.
1) a \`json\` block: manifest.json with id (a-z, 0-9, dashes), name, version "1.0.0", description, author, main "main.js".
2) a \`js\` block: main.js that calls SecondBrain.definePlugin({ activate(api) { ... } }).
Rules: plain browser JavaScript, no imports, no build step, only the documented api.* functions plus standard DOM/fetch. Keep it small and readable. Escape user text you put in innerHTML. Never ask the user to edit files.
NEVER ask questions and never answer in prose. If something is missing (for example an image the user mentions), make a sensible choice yourself, such as drawing a small inline SVG or using an emoji, and say what you chose in the manifest description. Your whole reply must be the two code blocks.

=== PLUGIN API DOCS ===
${docs}
=== END DOCS ===

THE USER WANTS THIS PLUGIN:
${description}
`;
}

function parse(text) {
  // accept fences with extra words after the language (```js title="main.js") and any order
  const blocks = [...text.matchAll(/```([^\n`]*)\n([\s\S]*?)```/g)].map((m) => ({ lang: (m[1].trim().split(/\s+/)[0] || "").toLowerCase(), info: m[1].toLowerCase(), body: m[2] }));
  const asJson = (b) => { try { const o = JSON.parse(b.body); return o && typeof o === "object" && o.id ? o : null; } catch { return null; } };
  const man = blocks.find((b) => asJson(b));
  const js = blocks.find((b) => /definePlugin/.test(b.body) && !asJson(b));
  if (!man || !js) {
    const cleaned = text.replace(/\s+/g, " ").trim().slice(0, 500);
    const login = /not logged in|log ?in|authenticate|api key|unauthorized/i.test(text) ? " It looks like the CLI is not logged in: run `claude auth login` (or `codex login`) once in a terminal." : "";
    throw new Error("The AI did not return a manifest block and a code block." + login + (cleaned ? " It said: \"" + cleaned + "\"" : " It returned nothing."));
  }
  const manifest = asJson(man);
  if (!ID_RE.test(String(manifest.id))) throw new Error("The manifest id must be a-z, 0-9 and dashes.");
  manifest.main = "main.js"; manifest.version = manifest.version || "1.0.0"; manifest.name = manifest.name || manifest.id;
  return { manifest, main: js.body.trim() + "\n" };
}

async function build({ rootDir, userDir, description, provider }) {
  if (!description || description.trim().length < 8) throw new Error("Describe what the plugin should do (a sentence or two).");
  const prompt = promptFor(rootDir, description.trim());
  let out = "";
  if (provider === "claude") {
    const r = await runCli("claude", ["-p", "--output-format", "text", "--tools", "", "--setting-sources", ""], prompt, os.tmpdir(), 240000);
    out = (r.out || "").trim();
    if (!out) throw new Error((r.err || "Claude returned nothing. Is the claude CLI installed and logged in?").slice(-400));
  } else {
    const tmp = path.join(os.tmpdir(), "sb-plugin-" + Date.now() + ".txt");
    const r = await runCli("codex", ["exec", "--skip-git-repo-check", "--ephemeral", "--color", "never", "-s", "read-only", "-o", tmp, "-C", os.tmpdir(), "-"], prompt, os.tmpdir(), 280000);
    try { out = fs.readFileSync(tmp, "utf8").trim(); fs.unlinkSync(tmp); } catch { /* none */ }
    if (!out) throw new Error((r.err || r.out || "Codex returned nothing. Is the codex CLI installed and logged in?").slice(-400));
  }
  const { manifest, main } = parse(out);
  let id = manifest.id, n = 2;
  while (fs.existsSync(path.join(userDir, id))) id = manifest.id + "-" + n++;
  manifest.id = id;
  const dir = path.join(userDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(dir, "main.js"), main);
  return { id, manifest, main, dir };
}

module.exports = { promptFor, parse, build };

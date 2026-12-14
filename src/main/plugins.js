"use strict";
// Plugin discovery. A plugin is a folder with manifest.json + a main script. Bundled plugins live in <app>/plugins,
// user plugins in <userData>/plugins. User plugins are OFF until you enable them: a plugin runs with the same access as the app.
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

function readManifest(dir) {
  const file = path.join(dir, "manifest.json");
  if (!fs.existsSync(file)) return null;
  let m;
  try { m = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { error: "manifest.json is not valid JSON: " + e.message }; }
  if (!m.id || !ID_RE.test(m.id)) return { error: "manifest needs an id like \"daily-notes\" (a-z, 0-9, dashes)" };
  if (!m.name || !m.version) return { error: "manifest needs name and version" };
  const main = path.join(dir, m.main || "main.js");
  if (!fs.existsSync(main)) return { error: "main script not found: " + (m.main || "main.js") };
  return { manifest: m, main };
}

function discover(bundledDir, userDir, enabledMap = {}) {
  const found = new Map();
  for (const [source, base] of [["bundled", bundledDir], ["user", userDir]]) {
    let names = [];
    try { names = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { continue; }
    for (const name of names) {
      const dir = path.join(base, name);
      const r = readManifest(dir);
      if (!r) continue;
      if (r.error) { found.set(name, { id: name, name, version: "?", source, dir, enabled: false, error: r.error }); continue; }
      const m = r.manifest;
      const enabled = m.id in enabledMap ? !!enabledMap[m.id] : source === "bundled" && m.defaultEnabled !== false;
      found.set(m.id, { id: m.id, name: m.name, version: m.version, description: m.description || "", author: m.author || "", source, dir, enabled, url: pathToFileURL(r.main).href, permissions: m.permissions || [] });
    }
  }
  return [...found.values()];
}

module.exports = { discover, readManifest, ID_RE };

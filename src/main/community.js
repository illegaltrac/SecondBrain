"use strict";
// Community plugins. A plugin is shared as one .sbplugin file (JSON: manifest + its text files). A registry is a JSON list
// of plugins hosted anywhere over https (a GitHub repo works well). Every registry install is verified against the sha256
// in the registry entry, size-limited, validated, and saved switched OFF so you can read the code before enabling it.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ID_RE } = require("./plugins");

const FORMAT = "secondbrain-plugin@1";
const REGISTRY_FORMAT = "secondbrain-registry@1";
const MAX_FILE = 300 * 1024, MAX_FILES = 12, MAX_BUNDLE = 1.5 * 1024 * 1024;
const ALLOWED = /^[a-z0-9][a-z0-9._-]*\.(js|json|css|md|txt|svg)$/i;

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** Throws a readable error unless the object is a safe, well-formed plugin bundle. */
function validateBundle(b) {
  if (!b || b.format !== FORMAT) throw new Error("Not a SecondBrain plugin file (format must be " + FORMAT + ").");
  const m = b.manifest;
  if (!m || !ID_RE.test(String(m.id || ""))) throw new Error("The plugin id must be a-z, 0-9 and dashes.");
  if (!m.name || !m.version) throw new Error("The manifest needs a name and a version.");
  const files = b.files || {};
  const names = Object.keys(files);
  if (!names.length || names.length > MAX_FILES) throw new Error("A plugin needs 1 to " + MAX_FILES + " files.");
  for (const n of names) {
    if (!ALLOWED.test(n) || n.includes("..") || n.includes("/") || n.includes("\\")) throw new Error("File name not allowed: " + n);
    if (typeof files[n] !== "string" || files[n].length > MAX_FILE) throw new Error("File too large or not text: " + n);
  }
  const main = m.main || "main.js";
  if (!files[main]) throw new Error("The main script (" + main + ") is missing from the bundle.");
  if (!/definePlugin/.test(files[main])) throw new Error("main script must call SecondBrain.definePlugin.");
  return b;
}

/** Package a plugin folder into a bundle object. */
function packDir(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const files = {};
  for (const n of fs.readdirSync(dir)) {
    if (!ALLOWED.test(n) || n === "manifest.json") continue;
    const full = path.join(dir, n);
    if (fs.statSync(full).isFile()) files[n] = fs.readFileSync(full, "utf8");
  }
  return validateBundle({ format: FORMAT, manifest, files });
}

const serialize = (bundle) => JSON.stringify(bundle, null, 2) + "\n";

/** Install bundle text into userDir/<id>. expectSha (hex) is required for registry installs. Never overwrites a different plugin id. */
function installBundle(userDir, text, { expectSha, replace = false } = {}) {
  if (text.length > MAX_BUNDLE) throw new Error("Plugin file is too large.");
  if (expectSha && sha256(text) !== String(expectSha).toLowerCase()) throw new Error("Checksum mismatch: the downloaded plugin is not the one the registry listed. Not installed.");
  let b; try { b = JSON.parse(text); } catch { throw new Error("The plugin file is not valid JSON."); }
  validateBundle(b);
  const dir = path.join(userDir, b.manifest.id);
  if (fs.existsSync(dir) && !replace) throw new Error(`A plugin with id "${b.manifest.id}" is already installed. Remove it first or update it from the list.`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ ...b.manifest, main: b.manifest.main || "main.js" }, null, 2));
  for (const [n, body] of Object.entries(b.files)) fs.writeFileSync(path.join(dir, n), body);
  return { id: b.manifest.id, name: b.manifest.name, version: b.manifest.version, dir, sha256: sha256(text) };
}

async function fetchText(url, maxBytes = MAX_BUNDLE) {
  if (!/^https:\/\//i.test(url)) throw new Error("Only https:// addresses are allowed.");
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "SecondBrain" } });
  if (!r.ok) throw new Error("Download failed (" + r.status + ").");
  const t = await r.text();
  if (t.length > maxBytes) throw new Error("Download is too large.");
  return t;
}

/** Load a registry from https or from a local file (used for the bundled seed). */
async function loadRegistry(urlOrPath) {
  const text = /^https:\/\//i.test(urlOrPath) ? await fetchText(urlOrPath, 2 * 1024 * 1024) : fs.readFileSync(urlOrPath, "utf8");
  let r; try { r = JSON.parse(text); } catch { throw new Error("The registry is not valid JSON."); }
  if (r.format !== REGISTRY_FORMAT || !Array.isArray(r.plugins)) throw new Error("Not a SecondBrain registry (format must be " + REGISTRY_FORMAT + ").");
  const clean = r.plugins.filter((p) => p && ID_RE.test(String(p.id || "")) && p.name && p.bundle).map((p) => ({ id: p.id, name: String(p.name), version: String(p.version || "1.0.0"), description: String(p.description || ""), author: String(p.author || ""), bundle: String(p.bundle), sha256: String(p.sha256 || ""), homepage: String(p.homepage || ""), tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 6) : [] }));
  return { name: String(r.name || "Community plugins"), submitUrl: String(r.submitUrl || ""), plugins: clean };
}

/** Install a registry entry. Bundle may be an https URL or (for the bundled seed) a path relative to baseDir. */
async function installEntry(userDir, entry, baseDir, replace = false) {
  if (!/^[0-9a-f]{64}$/i.test(entry.sha256 || "")) throw new Error("This registry entry has no sha256, so it cannot be installed safely.");
  const text = /^https:\/\//i.test(entry.bundle) ? await fetchText(entry.bundle) : fs.readFileSync(path.join(baseDir, entry.bundle), "utf8");
  return installBundle(userDir, text, { expectSha: entry.sha256, replace });
}

/** Registry entry for a bundle (what an author submits to a registry). */
function entryFor(bundle, bundleUrl = "<URL where you host the .sbplugin file>") {
  const text = serialize(bundle), m = bundle.manifest;
  return { id: m.id, name: m.name, version: m.version, description: m.description || "", author: m.author || "", bundle: bundleUrl, sha256: sha256(text), homepage: m.homepage || "", tags: m.tags || [] };
}

module.exports = { FORMAT, REGISTRY_FORMAT, sha256, validateBundle, packDir, serialize, installBundle, installEntry, loadRegistry, entryFor, fetchText };

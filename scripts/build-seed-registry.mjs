// Rebuild community/bundles/*.sbplugin and community/registry.json from community/plugins-src/*.
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const require = createRequire(import.meta.url);
const c = require("../src/main/community.js");
const src = "community/plugins-src", out = "community/bundles";
fs.mkdirSync(out, { recursive: true });
const plugins = [];
for (const name of fs.readdirSync(src)) {
  const bundle = c.packDir(path.join(src, name));
  fs.writeFileSync(path.join(out, bundle.manifest.id + ".sbplugin"), c.serialize(bundle));
  plugins.push(c.entryFor(bundle, "bundles/" + bundle.manifest.id + ".sbplugin"));
}
fs.writeFileSync("community/registry.json", JSON.stringify({ format: c.REGISTRY_FORMAT, name: "Included examples", submitUrl: "", plugins }, null, 2) + "\n");
console.log("seed registry:", plugins.map((p) => p.id + " " + p.sha256.slice(0, 10)).join(", "));

// Package a plugin folder into a shareable .sbplugin file and print the registry entry for it.
//   node scripts/pack-plugin.mjs <plugin-folder> [out-file.sbplugin] [https://where/you/host/it.sbplugin]
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const require = createRequire(import.meta.url);
const c = require("../src/main/community.js");
const [dir, out, url] = process.argv.slice(2);
if (!dir) { console.error("usage: node scripts/pack-plugin.mjs <plugin-folder> [out.sbplugin] [hosted-url]"); process.exit(1); }
const bundle = c.packDir(dir);
const file = out || path.join(process.cwd(), bundle.manifest.id + ".sbplugin");
fs.writeFileSync(file, c.serialize(bundle));
console.log("wrote", file);
console.log("registry entry (add to the plugins list of your registry.json):");
console.log(JSON.stringify(c.entryFor(bundle, url), null, 2));

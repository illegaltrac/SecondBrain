// Bundles the renderer into src/renderer/dist/. The 3D view and dashboard are separate chunks loaded on first use.
import esbuild from "esbuild";
const watch = process.argv.includes("--watch");
const opts = { entryPoints: ["src/renderer/app.js"], bundle: true, outdir: "src/renderer/dist", splitting: true, entryNames: "app", chunkNames: "chunks/[name]-[hash]", platform: "browser", format: "esm", target: "chrome130", minify: !watch, sourcemap: watch, logLevel: "info" };
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); console.log("watching..."); } else { await esbuild.build(opts); console.log("built"); }

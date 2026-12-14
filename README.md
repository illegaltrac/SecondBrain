<p align="center"><img src="build/logo.png" width="160" alt="SecondBrain"></p>

# SecondBrain

**A fast markdown vault app that makes AI use fewer tokens on your notes.**

Open any folder of markdown notes. Read and edit them, explore them in a 3D graph and a dashboard, and let AI tools
work with them **without burning thousands of tokens opening whole files**: an agent asks for a one-screen map, then
for the few passages that answer its question. SecondBrain measures every answer and shows what it saved.

<p align="center"><img src="docs/screenshots/brain-blackhole.png" alt="The Brain: your notes as a black hole" width="900"></p>

## Why

- **Token-saving by design.** Measured on a 5,600-note vault, 12 questions: **17k tokens served instead of 194k**
  (91% less) compared with opening the matching notes whole. [Reproduce it on your vault](docs/AGENT-API.md#the-token-saving-workflow)
  with `node scripts/benchmark.mjs`.
- **Fast on huge vaults.** Opens a vault with 100,000+ files in seconds: one directory read per folder, note-free
  folders (images, models, exports) remembered and skipped, and note text is never held in memory.
- **Light.** About 300 MB of real memory idle and about 450 MB with the 3D view open on a 5,600-note vault, and the
  3D view frees itself when you leave it.
- **Any AI.** An MCP server (Claude, ChatGPT, Cursor, Codex...), a CLI and a local HTTP API. Agents can read, write,
  open notes and speak inside the app, and you can watch where they read.
- **Yours.** Plain markdown files on disk, no account, no cloud, MIT licensed.

## Features

| | |
|---|---|
| **Notes** | lazy file tree with right-click create/rename/delete (renames update links), a CodeMirror editor with `[[` autocomplete, live updates when files change on disk, tabs, reading and edit views, `[[wikilinks]]`, backlinks, outline, quick switcher (Ctrl+O), command palette (Ctrl+K), draggable and maximizable panels |
| **Brain** | your vault as a 3D graph: black hole, brain, galaxy, solar system, anatomy, DNA helix, globe. Zoom out as far as you like |
| **Dashboard** | activity heatmap, folder sunburst, top tags, growth, hubs, recent notes |
| **See the AI work** | notes an agent reads pulse in the graph with its name, a trail joins them, a live feed lists them |
| **Ask AI** | connect your own AI through MCP (paste one line into Claude, Codex, Cursor...) and chat with it inside the app. It answers from your notes with the token-saving tools. Plugin providers such as Ollama are available under advanced options |
| **Plugins** | commands, views, status items, markdown processors and AI providers; an AI plugin builder; a community registry |
| **Settings** | accent colour (presets or a full colour wheel), fonts, density, reading width, editor, rebindable hotkeys, per-permission agent controls, folders hidden from agents |

<p align="center">
<img src="docs/screenshots/brain-solar.png" width="440" alt="Solar system">
<img src="docs/screenshots/brain-anatomy.png" width="440" alt="Anatomy">
<img src="docs/screenshots/dashboard.png" width="440" alt="Dashboard">
<img src="docs/screenshots/settings-agents.png" width="440" alt="Agent access">
</p>

## Install

Download a build from the Releases page (Windows installer or portable, macOS, Linux AppImage), or run from source:

```bash
git clone <this repo>
cd secondbrain
npm install
npm start
```

Requires Node 20+ for development. On first launch choose **Open a vault** and pick any folder of markdown notes.

## Use it with an AI

Settings > Agent access shows your MCP config. For Claude Code, drop [`skills/secondbrain`](skills/secondbrain) into
`~/.claude/skills/`. Any other AI can read [`AGENTS.md`](AGENTS.md) or the skill file.

```bash
node cli/sb.mjs map                                   # one-screen overview, ~500 tokens
node cli/sb.mjs context "how does shop pricing work"  # passages only, inside a token budget
node cli/sb.mjs note "Shop Design" --section Prices   # one section, not the whole note
node cli/sb.mjs say "Done. Updated the Prices section."
```

Full reference: [docs/AGENT-API.md](docs/AGENT-API.md).

## Plugins

A plugin is two files. [docs/PLUGINS.md](docs/PLUGINS.md) documents the API; five examples live in
[`plugins/`](plugins). Describe a plugin in Settings > Plugins and your AI writes it for you. Share plugins as a single
`.sbplugin` file through a registry: [docs/COMMUNITY.md](docs/COMMUNITY.md).

## Safety

Reading is localhost-only and read-only. Writing and controlling the app need a token, can be switched off or limited per
capability, and folders can be hidden from agents entirely. Plugins run with the app's access, so they are off until you
enable them and registry installs are checksum-verified. See [SECURITY.md](SECURITY.md).

## Develop

```bash
npm test          # 21 unit and API tests, no network
npm run dev       # rebuild the renderer on change
npm run dist      # build installers (electron-builder)
```

See [CONTRIBUTING.md](CONTRIBUTING.md). The pure logic (indexing, search, token accounting, community bundles) has no
Electron dependency and is tested directly.

## License

MIT. See [LICENSE](LICENSE).

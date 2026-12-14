# GitHub release text (draft, review before posting)

**Repository description (one line):**
SecondBrain: a fast, local markdown vault app with a 3D brain graph, a dashboard, plugins, and an AI interface built to save tokens (about 91% fewer on our benchmark).

**Topics:** electron, markdown, knowledge-base, second-brain, obsidian-alternative, mcp, ai-agents, claude, codex, three-js, token-optimization, local-first

---

## SecondBrain 0.2.0

SecondBrain is a desktop app for a folder of markdown notes. It reads and edits them like any notes app, and it gives
AI tools a cheap, precise way to use them. The point is **saving tokens**: instead of an agent opening whole notes, it
asks for a one-screen map and then only the few passages that answer its question.

### The problem it solves
Notes vaults get big (ours has 5,600 notes and over 100,000 files). Letting an AI read them by opening files costs
thousands of tokens per question, is slow, and mostly loads text that does not matter. Obsidian-style apps also slow
down or hang when a vault has that many files.

### What you get
**Token-saving AI access**
- `map`, budgeted `context` passages, `outline`, section reads, and per-session de-duplication so an agent never reads the same passage twice.
- MCP server (Claude, ChatGPT, Cursor, Codex and others), a CLI, a local HTTP API and an installable agent skill.
- Measured on a 5,600-note vault over 12 questions: **17k tokens served instead of 194k (91% less)**. Run `node scripts/benchmark.mjs` on your own vault.
- Every answer is counted and the saving shows in the status bar.

**See the AI work**
- Notes an agent reads pulse in the graph with its name, a trail connects them, and a live feed lists them.
- Agents can (with your permission switches) write notes, open notes, switch views and speak inside the app. Writes need a local token; folders can be hidden from agents.

**A fast, light vault app**
- One directory read per folder, note-free folders remembered and skipped, note text never held in memory, cached index for instant start.
- About 300 MB idle, about 450 MB with the 3D view open; the 3D view frees itself when you leave it.
- Live file watching: changes made by other tools or agents appear immediately.

**Notes**
- File tree with right-click new note/folder, rename (links to the note are rewritten), move to `.trash`, reveal, copy link.
- CodeMirror editor with markdown highlighting and `[[wikilink]]` autocomplete, reading view, tabs, backlinks, outline, quick switcher (Ctrl+O), command palette (Ctrl+K).

**The Brain (3D graph)**
- Black hole, brain, galaxy, solar system, anatomy, DNA helix and globe forms, several colour palettes, zoom out as far as you like.

**Dashboard**
- Activity heatmap, folder sunburst, top tags, growth curve, hub notes, recent notes, with hover tooltips.

**Ask AI**
- Connect Codex, Claude, or a plugin provider (Ollama example). Answers are built from your notes with cited sources, and you can send more while it works.

**Plugins and community**
- Plugin API for commands, views, status items, markdown processors and chat providers. An AI plugin builder writes plugins from a description. Community plugins install as signed-by-hash `.sbplugin` bundles, switched off until you enable them.

**Settings**
- Accent colour (presets or a colour wheel), fonts, density, reading width, editor options, rebindable hotkeys, agent permissions.

### Install
Windows: download the release, or `npm install && npm run build && npm start`. Open any folder of markdown.
Connect an AI with the MCP config in `docs/AGENT-API.md` or the `skills/secondbrain` skill.

### Honest notes
- Windows is the tested platform. macOS and Linux builds are untested.
- The Claude CLI provider needs `claude auth login`; Codex works once signed in.
- Local only: no account, no cloud, MIT licensed.

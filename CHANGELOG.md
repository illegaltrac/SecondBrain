# Changelog

## 0.4.2

- The graph's View panel is gone: the View button now opens Customize, which has every setting the panel had (shape, colours, sliders and what to show)
- Fixed the Spread slider in Customize not changing the graph

## 0.4.1

- New sidebar on the left with the pages, your top folders with note counts, New note and Settings
- Home now floats over the graph: today, AI activity, calendar, weather and recent notes, with one box at the bottom to ask your vault
- Three new graph shapes: Tree, Mountains and Year rings. Globe is now called Planet
- Optional floor under the graph: grid, polar or dots
- Customize has tabs (View, Notes, AI, General) and picture previews of every shape
- Fixed the graph's old side panel showing behind the sidebar, and the sidebar covering the status bar

## 0.4.0

- Graph is now the main page: a tab strip over it opens Home, Universe, Calendar, Today, Search, AI, Ask, Stats and Custom as glass panels on top of the graph (Esc or the Graph tab brings the graph back)
- New Home: greeting and clock, today's note, weather (Open-Meteo, only the city name is sent), month calendar with edit dots, colour-coded categories with counts, live AI activity feed, recent notes
- New Universe: a glowing particle galaxy where every note is a star, clustered by folder, with pan, zoom, hover links, and stars that pulse when your AI reads them
- New Quick capture (Record button or Ctrl+Alt+R) with optional dictation: saves a timestamped line to today's note
- Colour dots and note counts on the top-level folders in the file tree
- Customize Home: choose which widgets show, set the weather city; new panel animations and effects
- The Brain is now called Graph; start page defaults to Graph

## 0.3.8

- Ask AI chat sessions: tabs at the top to run several chats, each answered by its own AI (pick Any connected AI or a specific one), rename with double-click, unread dot when another chat gets a reply

## 0.3.7

- New tabs: a + button in the tab bar and Ctrl+T open a blank tab; opening a note fills it. Rebindable in Settings > Hotkeys

## 0.3.6

- Galaxy now looks like the Milky Way: a bright central bar, two major and two minor spiral arms, and no stray notes floating outside the disc

## 0.3.5

- Fixed the Windows installer upload (setup and portable files no longer share a name)

## 0.3.4

- Fixed releases: Windows and Mac installers are now attached to the same release as the app bundle, so every platform can update

## 0.3.3

- Updating no longer needs a download: click Update now and SecondBrain downloads the new version, installs it and restarts itself
- Releases now include a prebuilt app bundle so copies run from source can update the same way

## 0.3.2

- Fixed the automated build: line endings are now consistent on every platform, so installers and updates build correctly

## 0.3.1

- Chat: connect your AI from the Connections screen (Claude Code, Codex, Claude Desktop, Cursor), nicer message bubbles, smooth pulsing connection orb
- Typing in the app chat now answers automatically: SecondBrain starts Claude in the background when no AI is listening (needs claude auth login once)
- Brain: camera can no longer sink into the black hole glow, render loop survives errors
- Updates: checked every 20 minutes and when you return to the app; the update log pops up as soon as a new version is found and first thing after updating

## 0.3.0

- Settings > Customize: theme presets, colour wheel for background/panels/text/borders, corner roundness, text size, hide rail items/panels/tabs, custom CSS editor (live), theme export/import.
- Galaxy form reworked into two spiral arms.
- Auto-update: the app checks the GitHub release (every 6 hours, switch in Settings > About), downloads new versions in the background and offers "Restart to update". A "What's new" window shows the update log.
- Ask AI now connects through MCP: copy-paste setup lines for Claude, Codex and others, live connection detection, and a two-way chat (`wait_for_user_message` + `say_in_app`).
- CodeMirror editor with markdown highlighting and wiki-link autocomplete, loaded only when you edit.
- File tree context menus: new note/folder, rename (rewrites links), move to `.trash`, reveal, copy link. Remembers open folders.
- Live file watching, cached index for instant startup, hidden-window test mode (`SB_TEST=1`).
- Dashboard redesign: unified dark palette, smooth growth curve with hover tooltips, rounded heatmap, charts follow the accent colour.
- New 3D forms: DNA helix and Globe (replace Clusters and Timeline).
- Colour wheel in Settings > Appearance for any accent colour; smoother buttons, fluid text sizing.

## 0.2.0

First public version.

- Vault app: lazy file tree, tabs, reading and edit views, wikilinks, backlinks, outline, quick switcher, command palette.
- Opens huge vaults fast: one `readdir` per folder, note-free folders remembered and skipped, note text never held in memory.
- **Token-saving agent access**: `map`, budgeted `context` passages, `outline`, section reads, per-session de-duplication,
  measured savings shown in the app. MCP server, CLI and local HTTP API; an agent skill (`skills/secondbrain`).
- See the AI work: reads pulse in the graph with the agent's name, a live activity feed, status bar item, follow mode.
- Agents can write notes, open notes, switch views, run commands and speak in the app (token protected, per-permission
  switches, folders hidden from agents).
- 3D Brain graph (black hole, brain, galaxy, solar system, anatomy, clusters, timeline) and a dashboard.
- AI chat with Codex CLI, Claude CLI, live agent sessions, or plugin providers (Ollama example).
- Settings with General, Appearance, Editor, rebindable Hotkeys, Plugins, Community, Agent access, About.
- Plugin system with a documented API, example plugins, an AI plugin builder, and a community registry with
  checksum-verified installs and `.sbplugin` export.

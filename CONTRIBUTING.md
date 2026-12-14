# Contributing

Thanks for helping. SecondBrain is small on purpose: keep it fast, keep memory low, keep dependencies near zero.

## Setup

```bash
git clone <your fork>
cd secondbrain
npm install
npm test          # unit tests (no network, no Electron)
npm start         # build the renderer bundle and launch
npm run dev       # rebuild the bundle on change (restart the app to reload main-process code)
```

## Layout

| path | what |
|---|---|
| `src/main` | Electron main process. `indexer.js`, `search.js`, `tokens.js`, `community.js`, `plugins.js` have no Electron imports and are unit tested. |
| `src/renderer` | UI. `app.js` is the app, `plugin-host.js` the plugin runtime, `ui/` the 3D brain and dashboard. |
| `plugins/` | bundled example plugins |
| `community/` | seed registry and example community plugins |
| `cli/`, `mcp/` | agent entry points (no dependencies) |
| `skills/secondbrain` | the agent skill |
| `docs/` | plugin, agent API and community docs |

## Guidelines

- Add a test for logic you add to the Electron-free modules.
- Anything that reads for agents must stay read-only. Anything that writes or drives the app needs the token and a permission switch.
- Keep UI motion to `transform` and `opacity`; respect the Animations setting.
- No decorative gradients or glow. Use the CSS variables (`--acc`, `--panel`...) so themes and accents keep working.
- Update `docs/PLUGINS.md` when you change the plugin API (the AI plugin builder reads it) and `docs/AGENT-API.md` when you change endpoints.

## Pull requests

Describe what changed and why, how you tested it, and include a screenshot for UI changes. Run `npm test` first.

## Plugins

You do not need a pull request to share a plugin: see `docs/COMMUNITY.md`.

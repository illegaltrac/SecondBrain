# AGENTS.md

Instructions for AI coding agents working **on this repository**, and for agents using SecondBrain **as a tool**.

## Using SecondBrain as a tool

Read [`skills/secondbrain/SKILL.md`](skills/secondbrain/SKILL.md). One-line version: ask for `map`, answer with `context`,
read one `--section` at a time, never open whole notes first. CLI: `node cli/sb.mjs`; MCP: `node mcp/server.mjs`.

## Working on the code

- Electron app. Main process in `src/main` (CommonJS), renderer in `src/renderer` (bundled by esbuild into
  `src/renderer/bundle.js`, which is git-ignored).
- `npm install`, `npm test` (node:test, no network), `npm start` (builds and launches), `npm run dev` (watch bundle).
- Pure logic (indexing, search, token accounting, community bundles) is in Electron-free modules with tests in `test/`.
  Keep new logic there and add a test.
- The plugin API is documented in `docs/PLUGINS.md`; `src/main/plugin-builder.js` feeds that file to an AI, so keep it accurate.
- The agent API is in `src/main/api.js` and documented in `docs/AGENT-API.md`. Reads must stay read-only; anything that
  writes or drives the app needs the token and a permission check.
- No dependencies in `src/main` beyond Electron. Avoid adding runtime packages.
- Do not use purple gradients, glow chips or decorative animation. The look is neutral graphite with one accent.

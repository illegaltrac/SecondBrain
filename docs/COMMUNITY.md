# Community plugins

SecondBrain has no central server. Sharing works through **registries**: a registry is one JSON file, hosted anywhere over
https (a GitHub repo is ideal), that lists plugins. Anyone can run one. You choose which registry the app uses in
Settings > Community.

## Installing

- **From a registry**: Settings > Community > Install. The file is downloaded, its sha256 is checked against the
  registry entry, it is validated, and it is saved to your plugins folder **switched off**. Read the code, then turn
  it on in Settings > Plugins.
- **From a file or link**: Settings > Community > Install from a file or link. There is no fingerprint to check, so the app
  asks you to confirm you trust the source (you can turn the warning off).

## Sharing your plugin

1. Build and test it (see [PLUGINS.md](PLUGINS.md)). It lives in your plugins folder.
2. Settings > Community > Share your plugin > **Export .sbplugin**. You get a single file and a registry entry.
   From a terminal: `node scripts/pack-plugin.mjs <plugin-folder> out.sbplugin https://where/you/host/it.sbplugin`.
3. Host the `.sbplugin` file over https (a GitHub release asset works).
4. Add the registry entry (with `bundle` set to that URL) to a registry's `plugins` list, usually by opening a pull request
   to a community registry repository.

## Run a registry

Create a repo with a `registry.json`:

```json
{
  "format": "secondbrain-registry@1",
  "name": "My plugin registry",
  "submitUrl": "https://github.com/you/registry/issues/new",
  "plugins": [
    {
      "id": "pomodoro",
      "name": "Pomodoro Timer",
      "version": "1.0.0",
      "description": "Focus timer in the status bar.",
      "author": "you",
      "bundle": "https://github.com/you/pomodoro/releases/download/v1.0.0/pomodoro.sbplugin",
      "sha256": "<64 hex characters>",
      "tags": ["productivity"]
    }
  ]
}
```

Point people at the raw URL (`https://raw.githubusercontent.com/you/registry/main/registry.json`) and have them paste it
into Settings > Community. To make it the default for your fork, change `loadRegistry` usage in `src/main/main.js`
(`community:registry`) to fall back to your URL.

Reviewing submissions: read `main.js` (it is small), check it only uses the documented `api`, and recompute the hash with
`node scripts/pack-plugin.mjs`.

## File format

A `.sbplugin` is JSON:

```json
{ "format": "secondbrain-plugin@1", "manifest": { "id": "...", "name": "...", "version": "..." }, "files": { "main.js": "..." } }
```

Limits: up to 12 text files (`.js .json .css .md .txt .svg`), 300 KB each, flat names (no folders), `main` must call
`SecondBrain.definePlugin`.

## What the app checks

- https only; downloads are size-limited and time-limited
- the sha256 must match the registry entry (registry installs)
- the id must match `a-z0-9-` and cannot overwrite an installed plugin
- file names are whitelisted (no paths, no `..`)
- installed **off**

None of this proves a plugin is harmless. A plugin is code that runs with the app's access. Read before enabling.

## Included examples

[`community/registry.json`](../community/registry.json) lists two example plugins (Pomodoro Timer, Note Table of
Contents). Their source is in [`community/plugins-src/`](../community/plugins-src); rebuild the bundles and the registry with
`node scripts/build-seed-registry.mjs`.

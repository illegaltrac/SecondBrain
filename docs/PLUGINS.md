# Writing plugins

A SecondBrain plugin is a folder with two files: `manifest.json` and `main.js`. No build step, no imports: plain browser
JavaScript that talks to the app through one object, `api`.

```
my-plugin/
  manifest.json
  main.js
```

## manifest.json

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "One sentence about what it does.",
  "author": "You",
  "main": "main.js"
}
```

| field | required | notes |
|---|---|---|
| `id` | yes | `a-z`, `0-9`, dashes. Must be unique. Namespaces your commands and views. |
| `name`, `version` | yes | shown in Settings > Plugins |
| `description`, `author`, `homepage`, `tags` | no | shown in the list and the community registry |
| `main` | no | defaults to `main.js` |
| `defaultEnabled` | no | bundled plugins only; `false` keeps it off until the user enables it |

## main.js

```js
SecondBrain.definePlugin({
  async activate(api) {
    api.commands.register({
      id: "hello",
      name: "Hello: say hi",
      run() { api.ui.notice("Hi from " + api.app.vaultName); },
    });
  },
  deactivate() { /* optional: stop timers here. Registrations are removed for you. */ },
});
```

Everything you register (`commands`, `views`, `events`, `markdown`, `chat`) is removed automatically when the plugin is
switched off. Only timers and listeners you create yourself need cleanup in `deactivate`.

## The api object

### `api.app`
`api.app.version` (string), `api.app.vaultName` (string).

### `api.vault`
| call | returns |
|---|---|
| `search(query)` | `Promise<[{path, title, snip, score}]>` ranked, every word must match |
| `read(path)` | `Promise<string>` full note text |
| `write(path, text)` | `Promise<true>` create or overwrite a note |
| `exists(path)` | `Promise<boolean>` |
| `list(dir)` | `Promise<{dirs, files, hidden}>` one folder level |
| `backlinks(path)` | `Promise<[{path, title, ctx}]>` |
| `resolve(nameOrTitle)` | `Promise<path or null>` |
| `notes()` | `[{path, title, mtime, size, words, tags, links}]` the index (synchronous) |
| `links()` | `{ [fromPath]: { [toPath]: count } }` |
| `activeNote()` | path of the open note, or `null` |
| `openNote(path)` | opens it |
| `reindex()` | re-scan the vault |

Paths are relative to the vault root with forward slashes: `Folder/Note.md`.

### `api.commands.register({ id, name, run })`
Adds an entry to the command palette (Ctrl+K). `run` may be async.

### `api.views.register({ id, title, icon, mount })`
Adds a button to the left rail and a full-page view. `icon` is the `d` attribute of a 24x24 SVG path. `mount(el)` fills
`el` and may return a function that is called when the user leaves the view.

### `api.events.on(name, callback)`
| event | payload |
|---|---|
| `index` | `{ notes, links }` after every scan |
| `note-open` | `{ path }` |
| `note-save` | `{ path }` |
| `view` | `{ view }` the view the user switched to |
| `agent-say` | `{ from, text }` an AI posted in the chat |
| `agent-activity` | `{ kind: "read"\|"search"\|"write", who, paths, q }` an AI used the vault |

### `api.markdown.addPostProcessor(fn)`
`fn(element, { path })` runs after a note is rendered in reading view. Modify `element` in place.

### `api.chat.registerProvider({ id, name, about, test, ask })`
Adds an AI to the Ask AI **Connect** screen. The user must connect a provider before chatting; `test()` (optional) returns `{ ok, detail }` and is run when they press Connect, so report clearly if your service is not reachable. `about` is one sentence shown on the card. `ask({ prompt, context, sources, notePath })` returns a promise of the answer
text (markdown, `[[wikilinks]]` become clickable). `context` is the relevant passages SecondBrain already selected for
the question inside a token budget; send that to your model, not whole notes.

### `api.status.set(text)`
Text in the status bar (one slot per plugin). `""` clears it.

### `api.ui.notice(text, ms)`
A toast.

### `api.storage.get()` / `api.storage.set(object)`
Per-plugin JSON storage that survives restarts.

### `api.openExternal(url)`
Opens an `http(s)` link in the browser.

## Styling

Use the app's CSS variables so your UI follows the theme and accent: `--bg`, `--panel`, `--panel2`, `--line`, `--text`,
`--muted`, `--faint`, `--acc`. Reusable classes: `.res` (a list row, with `<b>` title and `<small>` subtitle), `.more`
(muted text), `.pp-card`.

## Trust and safety

A plugin runs with the same access as the app: it can read and write your vault and make network requests. That is why
plugins you install are **off until you enable them** and why you should read the code first. Never install a plugin from
someone you do not trust. Plugins from a registry are verified against a sha256 fingerprint, which proves the file is the
one the registry listed, not that the code is safe.

## Examples

Working plugins live in [`plugins/`](../plugins) (commands, a view, events, a status item, a markdown processor, a chat
provider) and [`community/plugins-src/`](../community/plugins-src).

## Share it

See [COMMUNITY.md](COMMUNITY.md) to package a plugin as one `.sbplugin` file and list it in a registry.

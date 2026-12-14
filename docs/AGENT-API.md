# Agent API, CLI and MCP server

SecondBrain exists to **save tokens**. An AI that works on your notes by opening files burns thousands of tokens on text
it does not need. With SecondBrain it asks for a one-screen map, then for the few passages that answer the question,
then (if needed) for a single section. The app measures every answer and shows the saving.

Three ways in, all talking to the running app:

| | for | how |
|---|---|---|
| **MCP server** | Claude, ChatGPT, Cursor, Codex, any MCP client | `node mcp/server.mjs` |
| **CLI** | shell access, scripts, agents without MCP | `node cli/sb.mjs <command>` |
| **HTTP API** | anything else | `http://127.0.0.1:48620` |

## The token-saving workflow

1. `map` (about 500 tokens): folders, most-linked notes, recent edits, tags. Replaces listing directories.
2. `context "question"`: ranked **passages** from the best notes, inside a token budget (default 2500). A note you were
   already sent in this session comes back as a one-line stub if it has not changed.
3. `outline "Note"` then `note "Note" --section "Heading"`: read one part. `--max N` truncates to N tokens.
4. Only read a whole note when you need all of it.

Measured on a 5,600-note vault, 12 questions: **17k tokens served vs 194k** to open the matching notes whole (91% less).
Reproduce on your vault: `node scripts/benchmark.mjs`. These are estimates (about 4 characters per token) and the
baseline assumes the agent opens each matching note in full.

## MCP

Add to your client's MCP config (Settings > Agent access has a copy button):

```json
{ "mcpServers": { "secondbrain": { "command": "node", "args": ["/path/to/secondbrain/mcp/server.mjs"] } } }
```

Zero dependencies. Tools: `vault_map`, `get_context`, `search_notes`, `outline`, `read_note`, `backlinks`,
`recent_notes`, `token_stats`, `vault_status`, and (with agent control on) `write_note`, `append_to_note`,
`replace_in_note`, `open_note`, `show_view`, `say_in_app`, `app_state`, `list_commands`, `run_command`, `reindex`.

The app shows which AI is calling (the MCP client name, or `SB_FROM`).

## CLI

```
node cli/sb.mjs map
node cli/sb.mjs context "how does the shop pricing work" --max 1500
node cli/sb.mjs search "shop pricing"
node cli/sb.mjs outline "Shop Design"
node cli/sb.mjs note "Shop Design" --section "Prices" --max 800
node cli/sb.mjs backlinks "Shop Design"
node cli/sb.mjs stats
node cli/sb.mjs say "Done. I updated the Prices section."     # speak inside the app
node cli/sb.mjs append "Inbox/ideas.md" "- try a night mode"
```

Set `SB_FROM="Claude"` so the app labels your reads. If the app is closed, read commands fall back to the vault on disk
(`SB_VAULT`, or the last vault the app opened).

## HTTP

Read endpoints (no token, localhost only, Host header checked):

| endpoint | returns |
|---|---|
| `/map` | one-screen vault overview |
| `/context?q=&max_tokens=&n=` | passages for a question |
| `/search?q=&n=&format=text` | `path \| snippet` lines |
| `/outline?path=` | headings with token cost per section |
| `/note?path=&section=&max_tokens=` | a note, a section, or a truncated note |
| `/backlinks?path=&format=text` | linking notes with the sentence |
| `/recent?n=` | newest notes |
| `/stats` | tokens saved (estimate) |
| `/status`, `/reindex` | state, rescan |

Send `x-sb-agent: <name>` to be labelled in the app and `x-sb-session: <id>` to scope "already sent" tracking.

Control endpoints need the token (`Authorization: Bearer <token>`), read from the `agent-token` file in the app data
folder (`%APPDATA%/SecondBrain` on Windows, `~/Library/Application Support/SecondBrain` on macOS,
`~/.config/SecondBrain` on Linux):

| endpoint | body |
|---|---|
| `POST /write` | `{path, text, overwrite?}` |
| `POST /append` | `{path, text}` |
| `POST /replace` | `{path, find, replace}` |
| `POST /open` | `{path}` open a note in the window |
| `POST /view` | `{view}` notes, dash, brain, chat, settings |
| `POST /say` | `{text, from}` post in the app chat |
| `POST /command` | `{id}` run a palette command |
| `GET /state`, `GET /commands` | what the user sees / available commands |

## Seeing the AI work

Every read lights up in the app: the notes pulse in the Brain graph with the agent's name and a trail joins them, the
side panel lists recent activity, and the status bar shows what is being read. Writes pulse green. The graph can
follow the AI (Settings > Agent access).

## Safety

- Reading is localhost-only and read-only. Web pages cannot reach it (Host check, no CORS).
- Writing needs the token, can be switched off entirely, and can be limited per capability (write, drive the app, post
  in chat).
- **Folders hidden from agents**: notes inside cannot be searched, read, linked or written through the API.
- Writes are limited to `.md`, `.markdown`, `.txt`, `.canvas`, never into hidden (`.`) folders or outside the vault.
- The token can be regenerated at any time.

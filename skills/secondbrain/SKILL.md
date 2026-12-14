---
name: secondbrain
description: Read, search, write and control the user's markdown vault through the SecondBrain app while spending as few tokens as possible. Use whenever the user asks about their notes, vault, docs, knowledge base or "what did I write about X", BEFORE opening files, grepping folders or reading whole notes.
---

# SecondBrain: token-saving access to the user's vault

SecondBrain is a desktop app that indexes the user's markdown vault and answers with **only the passages that matter**.
Opening whole notes is the expensive mistake: one note can be thousands of tokens. Use this skill instead.

## Rules (follow in this order)

1. **Start with the map.** One call, about 500 tokens: folders, most-linked notes, recent edits, tags.
2. **Answer questions with `context`.** It returns ranked passages inside a token budget and will not resend a note you
   already have. Do not grep folders or open files first.
3. **Read parts, not files.** `outline` shows headings with their token cost; `note --section` reads one section;
   `--max N` truncates. Read a whole note only when you truly need all of it.
4. **Say what you used.** Cite notes as `[[Note Title]]`.
5. **Write small.** Prefer `append` or `replace` over rewriting a note.
6. **Talk through the app** when the user is looking at it: `say "..."` posts your short result in SecondBrain's chat.

If the app is closed, reads still work from the vault on disk, but start the app for the efficient endpoints, the
graph view of what you read, and writing.

## How to call it

Use whichever is available, in this order:

**MCP tools** (if the client has the `secondbrain` server): `vault_map`, `get_context`, `search_notes`, `outline`,
`read_note` (with `section` / `max_tokens`), `backlinks`, `recent_notes`, `token_stats`, and for changes `write_note`,
`append_to_note`, `replace_in_note`, `open_note`, `show_view`, `say_in_app`, `app_state`, `list_commands`, `run_command`.

**CLI** (any shell). Set `SB_FROM` to your name so the app shows who is reading:

```bash
export SB_FROM="Claude"
node <secondbrain>/cli/sb.mjs map
node <secondbrain>/cli/sb.mjs context "how does the shop pricing work" --max 1500
node <secondbrain>/cli/sb.mjs outline "Shop Design"
node <secondbrain>/cli/sb.mjs note "Shop Design" --section "Prices" --max 800
node <secondbrain>/cli/sb.mjs search "shop pricing"
node <secondbrain>/cli/sb.mjs backlinks "Shop Design"
node <secondbrain>/cli/sb.mjs append "Inbox/ideas.md" "- night mode"
node <secondbrain>/cli/sb.mjs say "Updated the Prices section."
node <secondbrain>/cli/sb.mjs open "Shop Design.md"       # show it to the user
```

**HTTP** at `http://127.0.0.1:48620` (`/map`, `/context?q=&max_tokens=`, `/outline?path=`, `/note?path=&section=`).
Control endpoints need `Authorization: Bearer <token>` from the `agent-token` file in the app data folder.

`<secondbrain>` is the folder the app is installed in; the user can copy the exact paths from
Settings > Agent access.

## Typical flows

**"What did I decide about X?"**
`context "X decision" --max 1500` -> answer with citations. If a passage is cut off, `outline` that note and read the section.

**"Summarize my week."**
`map` (see recent edits) -> `context "this week"` or `recent 15` -> `outline` + `note --section` for the notes that matter.

**"Add this to my notes."**
`search` or `map` to find the right note -> `append` -> `say "Added to [[Note]]"` -> optionally `open`.

## What the user sees

Every note you read pulses in the app's 3D graph with your name on it and the side panel lists your activity, so the user
can follow where you are reading. Writes pulse green. Do not read notes you do not need.

## Limits and safety

- The user may hide folders from agents; those notes simply do not exist for you. Do not try to work around it.
- Writing can be switched off. If a control call returns 403, tell the user which setting blocks it (Settings > Agent access).
- Never put the agent token in notes, commits or messages.
- Token numbers shown in the app are estimates (about 4 characters per token).

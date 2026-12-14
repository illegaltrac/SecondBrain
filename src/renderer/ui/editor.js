// The note editor: CodeMirror 6 with markdown highlighting, [[wikilink]] autocomplete, history and tab indentation.
// Loaded only when you first edit a note, and destroyed when you leave edit mode (keeps memory low).
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, drawSelection, highlightActiveLine, Decoration, MatchDecorator, ViewPlugin, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting, HighlightStyle, indentUnit } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { tags as t } from "@lezer/highlight";

const accent = "var(--acc)";
const highlight = HighlightStyle.define([
  { tag: t.heading1, color: "#fff", fontWeight: "700", fontSize: "1.55em" },
  { tag: t.heading2, color: "#fff", fontWeight: "700", fontSize: "1.3em" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], color: "#fff", fontWeight: "700", fontSize: "1.1em" },
  { tag: t.strong, fontWeight: "700", color: "#fff" },
  { tag: t.emphasis, fontStyle: "italic", color: "#e6e8ee" },
  { tag: t.strikethrough, textDecoration: "line-through", color: "var(--faint)" },
  { tag: [t.link, t.url], color: "var(--cyan)" },
  { tag: t.monospace, color: "#e9b86f", fontFamily: "ui-monospace,Consolas,monospace" },
  { tag: t.quote, color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: accent },
  { tag: t.list, color: accent },
]);

const theme = EditorView.theme({
  "&": { height: "100%", color: "#d5dae8", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { overflow: "auto", fontFamily: "var(--editor-ff)", lineHeight: "var(--editor-lh)" },
  ".cm-content": { fontSize: "var(--editor-font)", maxWidth: "var(--read-w, 840px)", margin: "0 auto", padding: "30px 36px 120px", caretColor: accent },
  ".cm-line": { padding: "0 2px" },
  ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.03)" },
  ".cm-cursor": { borderLeftColor: accent, borderLeftWidth: "2px" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "rgba(var(--acc-rgb),.28) !important" },
  ".cm-wikilink": { color: "#e9b86f", borderBottom: "1px dashed rgba(var(--acc-rgb),.5)" },
  ".cm-tooltip": { background: "var(--panel)", border: "1px solid var(--line2)", borderRadius: "10px", boxShadow: "0 12px 40px rgba(0,0,0,.6)", overflow: "hidden" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--ui-font)", maxHeight: "260px" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "4px 12px", color: "var(--muted)" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { background: "rgba(var(--acc-rgb),.2)", color: "#fff" },
  ".cm-completionDetail": { color: "var(--faint)", marginLeft: "10px", fontStyle: "normal" },
  ".cm-placeholder": { color: "var(--faint)" },
}, { dark: true });

// [[wikilinks]] get their own colour
const wikiDeco = new MatchDecorator({ regexp: /\[\[[^\]\n]*\]\]/g, decoration: Decoration.mark({ class: "cm-wikilink" }) });
const wikilinks = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = wikiDeco.createDeco(view); }
  update(u) { this.decorations = wikiDeco.updateDeco(u, this.decorations); }
}, { decorations: (v) => v.decorations });

/** Type [[ and pick a note: matches titles first, then paths. */
function wikilinkSource(getNotes) {
  return (ctx) => {
    const m = ctx.matchBefore(/\[\[[^\]\n|#]*/);
    if (!m) return null;
    const q = m.text.slice(2).toLowerCase();
    const notes = getNotes() || [];
    const scored = [];
    for (const n of notes) {
      const lt = n.title.toLowerCase();
      let s = -1;
      if (!q) s = n.mtime / 1e13; else if (lt.startsWith(q)) s = 100; else if (lt.includes(q)) s = 60; else if (n.path.toLowerCase().includes(q)) s = 20;
      if (s >= 0) scored.push([s, n]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    const after = ctx.state.doc.sliceString(ctx.pos, ctx.pos + 2);
    return {
      from: m.from + 2, filter: false,
      options: scored.slice(0, 40).map(([, n]) => ({
        label: n.title, detail: n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "",
        apply: (view, _c, from, to) => { const end = after === "]]" ? to + 2 : to; view.dispatch({ changes: { from, to: end, insert: n.title + "]]" }, selection: { anchor: from + n.title.length + 2 } }); },
      })),
    };
  };
}

export function createEditor(parent, { text, onChange, notes, tabSize = 2, spellcheck = false, hint = "" }) {
  parent.innerHTML = "";
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        history(), drawSelection(), highlightActiveLine(), closeBrackets(), indentUnit.of(" ".repeat(tabSize)), EditorState.tabSize.of(tabSize),
        markdown(), syntaxHighlighting(highlight), wikilinks, theme, EditorView.lineWrapping,
        autocompletion({ override: [wikilinkSource(notes)], activateOnTyping: true, icons: false }),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.contentAttributes.of({ spellcheck: spellcheck ? "true" : "false", "aria-label": "Note editor" }),
        placeholder(hint),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()); }),
      ],
    }),
  });
  return {
    view,
    getText: () => view.state.doc.toString(),
    setText(next) { if (next === view.state.doc.toString()) return; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }); },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}

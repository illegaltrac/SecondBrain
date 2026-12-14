// Word Count: demonstrates events, the status bar and a markdown post-processor.
SecondBrain.definePlugin({
  activate(api) {
    const show = () => {
      const p = api.vault.activeNote();
      const rec = p && api.vault.notes().find((n) => n.path === p);
      api.status.set(rec ? rec.words.toLocaleString() + " words" : "");
    };
    api.events.on("note-open", show);
    api.events.on("note-save", show);
    api.events.on("index", show);
    api.markdown.addPostProcessor((el) => {
      const words = (el.innerText.match(/\S+/g) || []).length;
      if (words < 80) return;
      const line = document.createElement("div");
      line.style.cssText = "color:var(--faint);font-size:12px;margin:-6px 0 14px";
      line.textContent = Math.max(1, Math.round(words / 220)) + " min read";
      el.prepend(line);
    });
  },
  deactivate() {},
});

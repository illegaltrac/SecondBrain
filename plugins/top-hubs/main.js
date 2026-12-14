SecondBrain.definePlugin({
  activate(api) {
    api.views.register({
      id: "hubs",
      title: "Hubs",
      icon: "M12 5a2 2 0 1 0 0 .01 M5 18a2 2 0 1 0 0 .01 M19 18a2 2 0 1 0 0 .01 M12 7v5 M12 12l-6 5 M12 12l6 5",
      mount(el) {
        const notes = api.vault.notes().slice().sort((a, b) => b.links - a.links).slice(0, 40);
        el.innerHTML = "<div style='padding:28px 34px;max-width:820px'><h2 style='margin:0 0 4px;color:#fff'>Top hubs</h2><p style='color:var(--muted);margin:0 0 16px'>The notes with the most outgoing links.</p></div>";
        const box = el.firstChild;
        for (const n of notes) {
          const row = document.createElement("div");
          row.className = "res";
          row.innerHTML = "<b></b><small></small>";
          row.firstChild.textContent = n.title + "  (" + n.links + ")";
          row.lastChild.textContent = n.path;
          row.onclick = () => api.vault.openNote(n.path);
          box.append(row);
        }
      },
    });
  },
});

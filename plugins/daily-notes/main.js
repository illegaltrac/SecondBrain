// Daily Notes: one command that opens today's note, creating it from a small template if it does not exist yet.
SecondBrain.definePlugin({
  activate(api) {
    api.commands.register({
      id: "open-today",
      name: "Daily Notes: open today's note",
      async run() {
        const d = new Date();
        const iso = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        const path = "Daily/" + iso + ".md";
        if (!(await api.vault.exists(path))) {
          await api.vault.write(path, "# " + iso + "\n\n## Today\n\n- \n\n## Notes\n\n");
          api.vault.reindex();
          api.ui.notice("Created " + path);
        }
        api.vault.openNote(path);
      },
    });
  },
});

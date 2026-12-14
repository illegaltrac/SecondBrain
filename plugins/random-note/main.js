SecondBrain.definePlugin({
  activate(api) {
    api.commands.register({
      id: "open-random",
      name: "Random Note: open a random note",
      run() {
        const notes = api.vault.notes();
        if (!notes.length) return api.ui.notice("The vault is still indexing.");
        api.vault.openNote(notes[Math.floor(Math.random() * notes.length)].path);
      },
    });
  },
});

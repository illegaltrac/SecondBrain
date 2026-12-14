// Ollama Chat: a chat provider that talks to a local Ollama server. The app passes the question and the most relevant notes.
SecondBrain.definePlugin({
  async activate(api) {
    let model = ((await api.storage.get()) || {}).model || "llama3.1";
    api.chat.registerProvider({
      id: "ollama",
      name: "Ollama",
      about: "A model running on this computer through Ollama (http://127.0.0.1:11434). Nothing leaves your machine.",
      async test() {
        try {
          const r = await fetch("http://127.0.0.1:11434/api/tags");
          if (!r.ok) return { ok: false, detail: "Ollama answered " + r.status };
          const names = ((await r.json()).models || []).map((m) => m.name);
          return names.length ? { ok: true, detail: "Running. Models: " + names.slice(0, 4).join(", ") } : { ok: false, detail: "Ollama is running but has no models. Run: ollama pull llama3.1" };
        } catch { return { ok: false, detail: "Ollama is not running. Start it, then check again." }; }
      },
      async ask({ prompt, context }) {
        const res = await fetch("http://127.0.0.1:11434/api/chat", {
          method: "POST",
          body: JSON.stringify({ model, stream: false, messages: [
            { role: "system", content: "Answer from the vault notes in CONTEXT. Name the notes you used as [[Note Title]]. If the notes do not contain the answer, say so." },
            { role: "user", content: "CONTEXT:\n" + context + "\n\nQUESTION:\n" + prompt },
          ] }),
        });
        if (!res.ok) throw new Error("Ollama answered " + res.status + ". Is it running, and is the model '" + model + "' pulled?");
        return (await res.json()).message.content;
      },
    });
    api.commands.register({
      id: "set-model",
      name: "Ollama: choose model",
      async run() {
        const m = prompt("Ollama model name", model);
        if (m) { model = m.trim(); await api.storage.set({ model }); api.ui.notice("Ollama model: " + model); }
      },
    });
  },
});

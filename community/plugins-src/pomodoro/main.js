// Pomodoro Timer: a countdown in the status bar, controlled from the command palette (Ctrl+K).
SecondBrain.definePlugin({
  activate(api) {
    let timer = 0, end = 0, label = "";
    const draw = () => {
      const left = Math.max(0, Math.round((end - Date.now()) / 1000));
      if (left === 0) { stop(); api.ui.notice(label + " finished"); return; }
      api.status.set(label + " " + String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0"));
    };
    const start = (minutes, name) => { stop(); label = name; end = Date.now() + minutes * 60000; timer = setInterval(draw, 1000); draw(); api.ui.notice(name + " started"); };
    const stop = () => { clearInterval(timer); timer = 0; api.status.set(""); };
    api.commands.register({ id: "focus", name: "Pomodoro: start 25 minute focus", run: () => start(25, "Focus") });
    api.commands.register({ id: "break", name: "Pomodoro: start 5 minute break", run: () => start(5, "Break") });
    api.commands.register({ id: "stop", name: "Pomodoro: stop", run: stop });
    api.events.on("view", () => {});
    this.stop = stop;
  },
  deactivate() { if (this.stop) this.stop(); },
});

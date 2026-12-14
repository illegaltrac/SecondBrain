// Plugin host. Loads enabled plugins and gives each one a scoped API (docs/PLUGINS.md).
// Plugins are plain scripts that call SecondBrain.definePlugin({ activate(api), deactivate() }).
// They run with the same access as the app, so user plugins are off until you enable them.

export function createHost(core) {
  const loaded = new Map(); // id -> { def, api, cleanups, error }
  let loading = null;

  window.SecondBrain = {
    version: "1",
    definePlugin(def) { if (loading) loading.def = def; },
  };

  function makeApi(meta, rec) {
    const own = (off) => { rec.cleanups.push(off); return off; };
    return Object.freeze({
      id: meta.id,
      version: meta.version,
      app: { version: core.appVersion, get vaultName() { return core.vaultName(); } },
      vault: {
        search: (q) => core.sb.search(q),
        read: (p) => core.sb.read(p),
        write: (p, text) => core.sb.write(p, text),
        exists: (p) => core.sb.exists(p),
        list: (dir) => core.sb.list(dir || ""),
        backlinks: (p) => core.sb.backlinks(p),
        resolve: (name) => core.sb.resolve(name),
        notes: () => core.notes().slice(),
        links: () => core.links(),
        activeNote: () => core.activePath(),
        openNote: (p) => core.openPath(p),
        reindex: () => core.sb.indexStart(false),
      },
      commands: { register: (cmd) => own(core.commands.register({ ...cmd, id: meta.id + ":" + cmd.id, plugin: meta.name })) },
      views: { register: (v) => own(core.views.register({ ...v, id: meta.id + ":" + v.id, plugin: meta.name })) },
      events: { on: (name, cb) => own(core.events.on(name, cb)) },
      markdown: { addPostProcessor: (fn) => own(core.markdown.add(fn)) },
      chat: { registerProvider: (p) => own(core.chatProviders.register({ ...p, id: meta.id + ":" + p.id, plugin: meta.name })) },
      status: { set: (text) => core.statusRight(meta.id, text) },
      ui: { notice: (text, ms) => core.toast(text, ms) },
      storage: { get: () => core.sb.plugins.dataGet(meta.id), set: (d) => core.sb.plugins.dataSet(meta.id, d) },
      openExternal: (url) => core.sb.openExternal(url),
    });
  }

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url; s.onload = () => { s.remove(); resolve(); }; s.onerror = () => { s.remove(); reject(new Error("could not load " + url)); };
      document.head.append(s);
    });
  }

  async function activate(meta) {
    if (loaded.has(meta.id)) return;
    const rec = { meta, def: null, cleanups: [], error: null };
    loaded.set(meta.id, rec);
    loading = rec;
    try {
      await loadScript(meta.url + "?v=" + Date.now());
      if (!rec.def || typeof rec.def.activate !== "function") throw new Error("the script did not call SecondBrain.definePlugin({ activate })");
      await rec.def.activate(makeApi(meta, rec));
    } catch (e) { rec.error = String(e && e.message ? e.message : e); console.error("[plugin " + meta.id + "]", e); }
    loading = null;
  }

  async function deactivate(id) {
    const rec = loaded.get(id); if (!rec) return;
    try { rec.def && rec.def.deactivate && (await rec.def.deactivate()); } catch (e) { console.error(e); }
    for (const off of rec.cleanups.reverse()) { try { off(); } catch { /* ignore */ } }
    core.statusRight(id, "");
    loaded.delete(id);
  }

  return { activate, deactivate, error: (id) => (loaded.get(id) ? loaded.get(id).error : null), isLoaded: (id) => loaded.has(id) };
}

/** Tiny registry: register() returns an unregister function. */
export function registry(onChange) {
  const items = new Map();
  return {
    register(item) { items.set(item.id, item); onChange && onChange(); return () => { items.delete(item.id); onChange && onChange(); }; },
    all: () => [...items.values()],
    get: (id) => items.get(id),
  };
}

export function emitter() {
  const subs = new Map();
  return {
    on(name, cb) { if (!subs.has(name)) subs.set(name, new Set()); subs.get(name).add(cb); return () => subs.get(name).delete(cb); },
    emit(name, data) { (subs.get(name) || []).forEach((cb) => { try { cb(data); } catch (e) { console.error("[event " + name + "]", e); } }); },
  };
}

"use strict";
const { contextBridge, ipcRenderer } = require("electron");
const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld("sb", {
  appInfo: inv("app:info"), vaultGet: inv("vault:get"), vaultPick: inv("vault:pick"), vaultOpen: inv("vault:open"),
  indexStart: inv("index:start"), indexGet: inv("index:get"),
  list: inv("fs:list"), read: inv("fs:read"), write: inv("fs:write"), exists: inv("fs:exists"), url: inv("fs:url"),
  search: inv("search"), backlinks: inv("backlinks"), resolve: inv("note:resolve"), context: inv("context"), reveal: inv("reveal"),
  chat: inv("chat"), detect: inv("chat:detect"), mem: inv("mem"), memDetail: inv("mem:detail"), openExternal: inv("open:external"),
  plugins: { remove: inv("plugins:remove"), prompt: inv("plugins:prompt"), build: inv("plugins:build"), list: inv("plugins:list"), enable: inv("plugins:enable"), folder: inv("plugins:folder"), dataGet: inv("plugins:data:get"), dataSet: inv("plugins:data:set") },
  community: { registry: inv("community:registry"), setRegistry: inv("community:setRegistry"), install: inv("community:install"), installFile: inv("community:installFile"), installUrl: inv("community:installUrl"), mine: inv("community:mine"), export: inv("community:export") },
  mcp: { status: inv("mcp:status"), ask: inv("mcp:ask"), cancel: inv("mcp:cancel") },
  updates: { check: inv("update:check"), state: inv("update:state"), install: inv("update:install"), changelog: inv("update:changelog") },
  fsops: { rename: inv("fs:rename"), trash: inv("fs:trash"), mkdir: inv("fs:mkdir") },
  cfg: { get: inv("cfg:get"), set: inv("cfg:set") },
  paths: inv("app:paths"), openPath: inv("app:openPath"),
  stats: { get: inv("stats:get"), reset: inv("stats:reset") },
  agent: { regen: inv("agent:regen"), info: inv("agent:info"), enable: inv("agent:enable"), reply: (id, res) => ipcRenderer.send("agent:reply", id, res) },
  on: (ch, cb) => { const f = (_e, d) => cb(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); },
});

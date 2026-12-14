// Shared by the CLI and the MCP server: find the running app's API, the control token, and the vault.
import fs from "fs";
import path from "path";

export const PORT = Number(process.env.SB_PORT) || 48620;

export function userDataDir() {
  if (process.env.SB_USERDATA) return process.env.SB_USERDATA;
  if (process.platform === "win32") return path.join(process.env.APPDATA || "", "SecondBrain");
  if (process.platform === "darwin") return path.join(process.env.HOME || "", "Library", "Application Support", "SecondBrain");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || "", ".config"), "SecondBrain");
}

export function token() {
  if (process.env.SB_TOKEN) return process.env.SB_TOKEN;
  try { return fs.readFileSync(path.join(userDataDir(), "agent-token"), "utf8").trim(); } catch { return ""; }
}

export function defaultVault() {
  if (process.env.SB_VAULT) return process.env.SB_VAULT;
  try { return JSON.parse(fs.readFileSync(path.join(userDataDir(), "config.json"), "utf8")).vault || process.cwd(); } catch { return process.cwd(); }
}

/** Call the running app. Returns { ok, status, data } or null when the app is not running. */
export async function call(pathname, { method = "GET", body, control = false, timeout = 9000, agent } = {}) {
  const headers = { "x-sb-agent": agent || process.env.SB_FROM || "Agent" };
  if (control) headers.authorization = "Bearer " + token();
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}${pathname}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    const t = await r.text();
    let data = t;
    try { data = JSON.parse(t); } catch { /* plain text */ }
    return { ok: r.ok, status: r.status, data };
  } catch { return null; }
}

export const NOT_RUNNING = "SecondBrain is not running. Start the SecondBrain app (it opens your last vault), then try again.";

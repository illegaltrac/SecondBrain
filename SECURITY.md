# Security

## Model

- The local API listens on `127.0.0.1` only. It checks the `Host` header and sends no CORS headers, so web pages cannot read it.
- Reads are read-only. Writing and driving the app need a token stored in the app data folder (mode 0600), can be switched
  off, and are limited per capability. Folders can be hidden from agents entirely.
- Plugins run with the full access of the app. They are off until the user enables them. Registry installs are
  checksum-verified; that proves integrity, not safety. Read plugin code before enabling it.
- The renderer is a local page with a strict Content-Security-Policy; the preload exposes a fixed set of IPC calls.

## Reporting

Please report vulnerabilities privately to the maintainers rather than in a public issue.

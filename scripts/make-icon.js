// Run with: electron icon/make.js   -> writes icon/secondbrain.png (512) and icon/secondbrain.ico
const { app, BrowserWindow, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");

function ico(pngs) {
  // pngs: [{size, buf}] largest first; PNG-compressed entries (Vista+)
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = 6 + 16 * pngs.length;
  const dir = [], data = [];
  for (const p of pngs) {
    const e = Buffer.alloc(16);
    e[0] = p.size >= 256 ? 0 : p.size; e[1] = p.size >= 256 ? 0 : p.size; e[2] = 0; e[3] = 0;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(p.buf.length, 8); e.writeUInt32LE(off, 12);
    off += p.buf.length; dir.push(e); data.push(p.buf);
  }
  return Buffer.concat([head, ...dir, ...data]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 512, height: 512, useContentSize: true, transparent: true, frame: false, webPreferences: { offscreen: false } });
  const svg = fs.readFileSync(path.join(__dirname, "..", "build", "icon.svg"), "utf8");
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${svg}</body>`));
  await new Promise((r) => setTimeout(r, 600));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const big = img;
  fs.writeFileSync(path.join(__dirname, "..", "build", "icon.png"), big.toPNG());
  // transparent in-app logo (no rounded-square background, room for the glow)
  const w2 = new BrowserWindow({ show: false, width: 592, height: 592, useContentSize: true, transparent: true, frame: false });
  const logo = fs.readFileSync(path.join(__dirname, "..", "build", "logo.svg"), "utf8");
  await w2.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${logo}</body>`));
  await new Promise((r) => setTimeout(r, 600));
  fs.writeFileSync(path.join(__dirname, "..", "build", "logo.png"), (await w2.webContents.capturePage({ x: 0, y: 0, width: 592, height: 592 })).toPNG());
  const sizes = [256, 128, 64, 48, 32, 16];
  const pngs = sizes.map((s) => ({ size: s, buf: big.resize({ width: s, height: s, quality: "best" }).toPNG() }));
  fs.writeFileSync(path.join(__dirname, "..", "build", "icon.ico"), ico(pngs));
  console.log("icon written", big.getSize());
  app.quit();
});

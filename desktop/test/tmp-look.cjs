const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "look-")));
const page = `<!doctype html><title>Player</title><style>body{margin:0;background:#0a0a0a;color:#fff;font:24px sans-serif}
#c{position:absolute;left:300px;top:120px;width:360px;height:360px;background:conic-gradient(from 40deg,#c33,#e90,#295,#36c,#c33);display:grid;place-items:center;font-size:60px}</style>
<p>Whole window: menus, lists, bar</p><div id=c>COVER</div>`;
const server = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(page); });
server.listen(0, "127.0.0.1", () => {
  process.env.RESONATE_DESKTOP_WEB_URL = `http://127.0.0.1:${server.address().port}`;
  require("../src/main.cjs");
  setTimeout(async () => {
    const win = BrowserWindow.getAllWindows()[0];
    const js = (code) => win.webContents.executeJavaScript(code);
    const state = (playing) => js(`resonateDesktop.setNowPlaying({title:"Taama",artist:"Mawa",playing:${playing},canPrevious:false,canNext:true,cover:{x:300,y:120,width:360,height:360}})`);
    for (const n of ["setThumbarButtons", "setThumbnailClip"]) { const f = win[n].bind(win); win[n] = (...a) => { const v = f(...a); console.log("CALL", n, JSON.stringify(a).slice(0, 200), "->", v); return v; }; }
    await js(`resonateDesktop.setRecent([{title:"First album",path:"/release/1"},{title:"Second album",path:"/release/2"}])`);
    await state(true);
    const { nativeImage } = require("electron");
    const png = nativeImage.createFromPath("src/start/icon.png").resize({ width: 16, height: 16 });
    const one = (icon, flags) => [{ icon, tooltip: "x", ...(flags ? { flags } : {}), click() {} }];
    for (const [name, options] of [["framed", {}], ["hidden-bar", { titleBarStyle: "hidden" }], ["overlay", { titleBarStyle: "hidden", titleBarOverlay: true }]]) {
      const w = new BrowserWindow({ width: 500, height: 400, title: `Plain ${name}`, ...options });
      await new Promise((r) => setTimeout(r, 2500));
      console.log("CALL", name, "png", w.setThumbarButtons(one(png)), "again", w.setThumbarButtons(one(png, ["enabled"])), "clip", w.setThumbnailClip({ x: 0, y: 0, width: 100, height: 100 }));
      if (name !== "framed") w.destroy();
    }
    const { createIcon } = require("../src/icons.cjs");
    const drawn = createIcon(nativeImage, "play", { color: [0, 0, 0] });
    console.log("CALL drawn sizes", JSON.stringify(drawn.getScaleFactors()), drawn.isEmpty());
    const w2 = new BrowserWindow({ width: 500, height: 400, title: "Plain drawn" });
    await new Promise((r) => setTimeout(r, 2500));
    console.log("CALL drawn", w2.setThumbarButtons(one(drawn))); w2.destroy();
    console.log("bounds", JSON.stringify(win.getBounds()), win.getTitle());
    fs.writeFileSync("look/ready", "1");
    const on = (name, run) => { if (fs.existsSync(`look/${name}`)) { fs.unlinkSync(`look/${name}`); run(); } };
    setInterval(() => { on("minimize", () => win.minimize()); on("plain", () => BrowserWindow.getAllWindows().filter((w) => w !== win).forEach((w) => w.destroy())); on("pause", () => state(false)); on("clip", () => win.setThumbnailClip({ x: 300, y: 120, width: 360, height: 360 })); }, 200);
  }, 9000);
});

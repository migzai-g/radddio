const { app, BrowserWindow, Menu, ipcMain, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { createLib } = require("./lib");
const { createWatcher } = require("./watch");
const { createServer } = require("./server");

app.setName("radddio");
if (process.platform === "linux") app.setDesktopName("radddio.desktop");
// Evita o erro do chrome-sandbox em algumas distros e liga teclas de mídia / MPRIS
app.commandLine.appendSwitch("no-sandbox");
app.commandLine.appendSwitch("disable-dev-shm-usage");
app.commandLine.appendSwitch("enable-features", "HardwareMediaKeyHandling,MediaSessionService");

const DATA = path.join(
  process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
  "radddio"
);

// progresso de importação vai para a janela (álbuns grandes demoram um pouco para copiar)
const lib = createLib(DATA, {
  progress: (p) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send("lib:progress", p);
  },
});

const watcher = createWatcher({
  dir: process.env.RADDDIO_WATCH || path.join(os.homedir(), "Músicas"),
  stateFile: path.join(DATA, "watched.json"),
  audio: lib.AUDIO,
  importPaths: lib.importPaths,
});
ipcMain.handle("watch:scan", () => watcher.scan());

const exts = (set) => [...set].map((x) => x.slice(1));

/* ---------- IPC ---------- */
ipcMain.handle("lib:load", () => lib.load());
ipcMain.handle("lib:save", (_e, items) => lib.save(items));

// arrastar e soltar: pasta vira álbum, arquivos viram faixas
ipcMain.handle("lib:addFiles", (_e, paths) => lib.importPaths(paths));
// soltar dentro de um álbum aberto: devolve só as faixas
ipcMain.handle("lib:addTracks", (_e, paths) => lib.importTracks(paths));

// No Linux o seletor não deixa escolher arquivo e pasta ao mesmo tempo,
// por isso são dois botões separados.
async function pick(e, options) {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, options);
  return r.canceled ? [] : r.filePaths;
}

ipcMain.handle("lib:pickFiles", async (e) =>
  lib.importPaths(
    await pick(e, {
      title: "adicionar músicas",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "áudio", extensions: exts(lib.AUDIO) }],
    })
  )
);

ipcMain.handle("lib:pickFolder", async (e) =>
  lib.importPaths(
    await pick(e, { title: "adicionar pasta ou álbum", properties: ["openDirectory", "multiSelections"] })
  )
);

ipcMain.handle("lib:pickTracks", async (e) =>
  lib.importTracks(
    await pick(e, {
      title: "adicionar faixas ao álbum",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "áudio", extensions: exts(lib.AUDIO) }],
    })
  )
);

ipcMain.handle("lib:coverFromPath", (_e, p) => lib.coverFromPath(p));

ipcMain.handle("lib:pickCover", async (e) => {
  const [file] = await pick(e, {
    title: "escolher imagem",
    properties: ["openFile"],
    filters: [{ name: "imagens", extensions: exts(lib.IMAGE) }],
  });
  return file ? lib.coverFromPath(file) : null;
});

ipcMain.handle("lib:deleteAsset", (_e, p) => lib.deleteAsset(p));

/* ---------- celular ---------- */
// RADDDIO_PORT=0 desliga o acesso pelo celular
function startServer() {
  const port = Number(process.env.RADDDIO_PORT ?? 4747);
  if (!port) return;
  const server = createServer(lib);
  server.on("error", (e) => console.error("acesso pelo celular indisponível:", e.message));
  server.listen(port, "127.0.0.1");
}

/* ---------- janela ---------- */
function createWindow() {
  const iconPath = path.join(__dirname, "build", "icon.png");
  const win = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 720,
    minHeight: 420,
    title: "radddio",
    backgroundColor: "#1c1c1e",
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
    },
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile("index.html");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [w] = BrowserWindow.getAllWindows();
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    startServer();
  });
  app.on("window-all-closed", () => app.quit());
}

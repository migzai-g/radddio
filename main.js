const { app, BrowserWindow, Menu, ipcMain, dialog } = require("electron");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const os = require("os");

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
const TRACKS = path.join(DATA, "tracks");
const COVERS = path.join(DATA, "covers");
const DB = path.join(DATA, "library.json");

const AUDIO = new Set([".mp3", ".flac", ".wav", ".ogg", ".opus", ".m4a", ".aac", ".webm", ".wma"]);
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"]);

const ext = (p) => path.extname(p).toLowerCase();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

fs.mkdirSync(TRACKS, { recursive: true });
fs.mkdirSync(COVERS, { recursive: true });

/* ---------- helpers ---------- */
async function copyIn(src, dir) {
  const dest = path.join(dir, `${uid()}-${path.basename(src)}`);
  await fsp.copyFile(src, dest);
  return dest;
}

// expande pastas recursivamente e devolve só arquivos de áudio
async function collectAudio(paths) {
  const out = [];
  for (const p of paths) {
    let st;
    try { st = await fsp.stat(p); } catch { continue; }
    if (st.isDirectory()) {
      const names = (await fsp.readdir(p)).sort();
      out.push(...(await collectAudio(names.map((n) => path.join(p, n)))));
    } else if (AUDIO.has(ext(p))) {
      out.push(p);
    }
  }
  return out;
}

async function addFiles(paths) {
  const files = await collectAudio(paths);
  const items = [];
  for (const f of files) {
    const dest = await copyIn(f, TRACKS);
    items.push({
      id: uid(),
      kind: "file",
      name: path.basename(f, ext(f)),
      file: dest,
      cover: "",
    });
  }
  return items;
}

async function coverFromPath(p) {
  if (!p || !IMAGE.has(ext(p))) return null;
  return copyIn(p, COVERS);
}

const inData = (p) => typeof p === "string" && path.resolve(p).startsWith(DATA + path.sep);

/* ---------- IPC ---------- */
ipcMain.handle("lib:load", async () => {
  try {
    const items = JSON.parse(await fsp.readFile(DB, "utf8"));
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
});

ipcMain.handle("lib:save", async (_e, items) => {
  const tmp = DB + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(items, null, 2));
  await fsp.rename(tmp, DB);
});

ipcMain.handle("lib:addFiles", (_e, paths) => addFiles(paths));

ipcMain.handle("lib:pickFiles", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: "adicionar músicas",
    properties: ["openFile", "openDirectory", "multiSelections"],
    filters: [{ name: "áudio", extensions: [...AUDIO].map((x) => x.slice(1)) }],
  });
  return r.canceled ? [] : addFiles(r.filePaths);
});

ipcMain.handle("lib:coverFromPath", (_e, p) => coverFromPath(p));

ipcMain.handle("lib:pickCover", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: "escolher imagem",
    properties: ["openFile"],
    filters: [{ name: "imagens", extensions: [...IMAGE].map((x) => x.slice(1)) }],
  });
  return r.canceled ? null : coverFromPath(r.filePaths[0]);
});

ipcMain.handle("lib:deleteAsset", async (_e, p) => {
  if (!inData(p)) return;
  try { await fsp.unlink(p); } catch {}
});

/* ---------- janela ---------- */
function createWindow() {
  const iconPath = path.join(__dirname, "build", "icon.png");
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 520,
    minHeight: 420,
    title: "radddio",
    backgroundColor: "#323437",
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
  });
  app.on("window-all-closed", () => app.quit());
}

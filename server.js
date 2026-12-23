"use strict";
// Acesso pelo celular: servidor HTTP somente leitura (sem Electron, testável com node puro).
// Escuta só em 127.0.0.1; quem publica para o celular é o "tailscale serve".

const fs = require("fs");
const http = require("http");
const path = require("path");

const MIME = {
  ".mp3": "audio/mpeg", ".flac": "audio/flac", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".webm": "audio/webm",
  ".wma": "audio/x-ms-wma",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".bmp": "image/bmp", ".avif": "image/avif",
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".webmanifest": "application/manifest+json",
};

const APP = path.join(__dirname, "mobile");
const root = (f) => path.join(__dirname, f);
// lista fechada: nada fora daqui é servido como arquivo do app
const STATIC = {
  // a mesma interface do desktop
  "/style.css": root("style.css"),
  "/script.js": root("script.js"),
  // o que é só do celular
  "/adapter.js": path.join(APP, "adapter.js"),
  "/mobile.css": path.join(APP, "mobile.css"),
  "/sw.js": path.join(APP, "sw.js"),
  "/manifest.webmanifest": path.join(APP, "manifest.webmanifest"),
  "/icon.png": root("build/icon.png"),
  "/icon-192.png": path.join(APP, "icon-192.png"),
};

const CSP = "default-src 'self'; img-src 'self' data:; media-src 'self' https:; style-src 'self' 'unsafe-inline'; script-src 'self'";

// o index.html do desktop, com os ajustes de celular
async function mobilePage() {
  const html = await fs.promises.readFile(root("index.html"), "utf8");
  return html
    .replace(/content="default-src[^"]*"/, `content="${CSP}"`)
    .replace('initial-scale=1"', 'initial-scale=1, viewport-fit=cover">\n  <meta name="theme-color" content="#0a0a0a"')
    .replace("</head>", '  <link rel="manifest" href="manifest.webmanifest">\n  <link rel="stylesheet" href="mobile.css">\n</head>')
    .replace('<script src="script.js"></script>', '<script src="adapter.js"></script>\n  <script src="script.js"></script>');
}

// recusa outros nomes de host (proteção contra DNS rebinding)
const hostOk = (host) => /^(127\.0\.0\.1|localhost|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d+)?$/i.test(host || "");

// a biblioteca no formato do desktop, trocando caminhos do disco por endereços
function publicLibrary(items) {
  return items.map((it) => {
    const id = encodeURIComponent(it.id);
    const o = { ...it, cover: it.cover ? "/cover/" + id : "" };
    if (it.kind === "file") o.file = "/media/" + id;
    else delete o.file;
    if (it.kind === "album") o.tracks = it.tracks.map((t) => ({ ...t, file: "/media/" + encodeURIComponent(t.id) }));
    return o;
  });
}

function audioPath(items, id) {
  for (const it of items) {
    if (it.kind === "file" && it.id === id) return it.file;
    if (it.kind === "album") {
      const t = it.tracks.find((x) => x.id === id);
      if (t) return t.file;
    }
  }
  return null;
}

async function sendFile(req, res, file, cache) {
  let st;
  try { st = await fs.promises.stat(file); } catch { st = null; }
  if (!st || !st.isFile()) return end(res, 404);
  const headers = {
    "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  };
  let start = 0;
  let last = st.size - 1;
  let status = 200;
  // Range é o que permite avançar e voltar na faixa
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) last = Math.min(Number(m[2]), last);
    } else {
      start = Math.max(0, st.size - Number(m[2]));
    }
    if (start > last || start >= st.size) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` });
      return res.end();
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${last}/${st.size}`;
  }
  headers["Content-Length"] = Math.max(0, last - start + 1);
  res.writeHead(status, headers);
  if (req.method === "HEAD" || !st.size) return res.end();
  const stream = fs.createReadStream(file, { start, end: last });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

function end(res, status) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(String(status));
}

function createServer(lib) {
  async function handle(req, res) {
    if (!hostOk(req.headers.host)) return end(res, 403);
    if (req.method !== "GET" && req.method !== "HEAD") return end(res, 405);
    const url = req.url.split("?")[0];
    if (url === "/") {
      const page = await mobilePage();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      return res.end(req.method === "HEAD" ? undefined : page);
    }
    if (Object.hasOwn(STATIC, url)) return sendFile(req, res, STATIC[url], "no-cache");

    if (url === "/api/library") {
      const body = JSON.stringify(publicLibrary(await lib.load()));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(req.method === "HEAD" ? undefined : body);
    }

    const m = /^\/(media|cover)\/([A-Za-z0-9_-]+)$/.exec(url);
    if (!m) return end(res, 404);
    const items = await lib.load();
    const file = m[1] === "media" ? audioPath(items, m[2]) : items.find((x) => x.id === m[2])?.cover;
    // só arquivos dentro da pasta de dados do radddio
    if (!file || !lib.inData(file)) return end(res, 404);
    return sendFile(req, res, file, "private, max-age=3600");
  }
  return http.createServer((req, res) => {
    handle(req, res).catch(() => (res.headersSent ? res.destroy() : end(res, 500)));
  });
}

module.exports = { createServer, publicLibrary, hostOk };

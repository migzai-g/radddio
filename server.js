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
// lista fechada: nada fora daqui é servido como arquivo do app
const STATIC = {
  "/": path.join(APP, "index.html"),
  "/app.js": path.join(APP, "app.js"),
  "/app.css": path.join(APP, "app.css"),
  "/sw.js": path.join(APP, "sw.js"),
  "/manifest.webmanifest": path.join(APP, "manifest.webmanifest"),
  "/icon.png": path.join(__dirname, "build", "icon.png"),
  "/icon-192.png": path.join(APP, "icon-192.png"),
};

// recusa outros nomes de host (proteção contra DNS rebinding)
const hostOk = (host) => /^(127\.0\.0\.1|localhost|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d+)?$/i.test(host || "");

// transforma a biblioteca no que o celular precisa, sem caminhos do disco
function publicLibrary(items) {
  const cover = (it) => (it.cover ? "/cover/" + encodeURIComponent(it.id) : "");
  return items.map((it) => {
    const o = { id: it.id, kind: it.kind, name: it.name, artist: it.artist || "", cover: cover(it), fav: !!it.fav };
    if (it.kind === "album") {
      o.year = it.year || "";
      o.tracks = it.tracks.map((t) => ({ id: t.id, name: t.name, artist: t.artist || "", dur: t.dur || 0 }));
    }
    if (it.kind === "playlist") o.refs = it.refs;
    if (it.kind === "file") o.dur = it.dur || 0;
    if (it.kind === "stream") o.url = it.url;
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

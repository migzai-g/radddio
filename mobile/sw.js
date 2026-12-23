"use strict";
// Offline: o app e a lista ficam guardados; músicas só quando o usuário manda baixar.
const SHELL = "radddio-app-2";
const DATA = "radddio-dados";     // lista e capas
const MEDIA = "radddio-baixados"; // faixas (quem grava é o app.js)
const FILES = ["/", "/style.css", "/script.js", "/adapter.js", "/mobile.css", "/manifest.webmanifest", "/icon.png", "/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.delete("radddio-app").then(() => self.clients.claim()));
});

// tenta o PC; se ele não responder, usa a cópia guardada (marcada com X-Offline)
async function networkFirst(request, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(res.status);
    await cache.put(request, res.clone()).catch(() => {});
    return res;
  } catch {
    const hit = await cache.match(request);
    if (!hit) return Response.error();
    const headers = new Headers(hit.headers);
    headers.set("X-Offline", "1");
    return new Response(hit.body, { status: hit.status, headers });
  }
}

// faixa baixada: responde do aparelho, inclusive pedaços (Range), para poder avançar
async function media(request) {
  const hit = await (await caches.open(MEDIA)).match(new URL(request.url).pathname);
  if (!hit) return fetch(request);
  const m = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") || "");
  if (!m) return hit;
  const blob = await hit.blob();
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${blob.size}` } });
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": hit.headers.get("Content-Type"),
      "Content-Range": `bytes ${start}-${end}/${blob.size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

// abre na hora pela cópia guardada e atualiza por trás, para a próxima abertura
async function shell(e) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(e.request, { ignoreSearch: true });
  const fresh = fetch(e.request).then(async (res) => {
    if (res.ok) await cache.put(e.request, res.clone());
    return res;
  });
  if (!hit) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return hit;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  if (url.pathname.startsWith("/media/")) e.respondWith(media(e.request));
  else if (url.pathname === "/api/library" || url.pathname.startsWith("/cover/")) e.respondWith(networkFirst(e.request, DATA));
  else if (FILES.includes(url.pathname)) e.respondWith(shell(e));
});

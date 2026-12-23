// Celular: faz o papel do preload.js do desktop, lendo a biblioteca pela rede.
(() => {
  "use strict";
  const MEDIA = "radddio-baixados";
  const KEY = "radddio-saved";
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  // ids de álbuns, playlists e faixas que o usuário mandou baixar
  let saved = read(KEY) || read("radddio-mobile")?.saved || [];
  const store = () => localStorage.setItem(KEY, JSON.stringify(saved));

  let down = new Set();   // endereços de faixas guardadas no aparelho
  let offline = false;
  let busy = false;
  let lib = [];
  let ctl = null;

  function notice(text) {
    let n = document.getElementById("notice");
    if (!n) {
      n = document.createElement("div");
      n.id = "notice";
      document.querySelector("main").prepend(n);
    }
    n.textContent = text;
    n.hidden = !text;
  }

  async function scan() {
    if (!window.caches) return;
    const keys = await (await caches.open(MEDIA)).keys();
    down = new Set(keys.map((r) => new URL(r.url).pathname));
  }

  const downloadable = (tracks) => tracks.filter((p) => !p.live);
  const isDown = (_it, tracks) => {
    const list = downloadable(tracks);
    return list.length > 0 && list.every((p) => down.has(p.src));
  };

  async function download(it, tracks, done) {
    if (busy) return notice("já tem um download em andamento");
    busy = true;
    const list = downloadable(tracks).filter((p) => !down.has(p.src));
    let i = 0;
    navigator.storage?.persist?.(); // pede para o Android não apagar sozinho
    try {
      const cache = await caches.open(MEDIA);
      for (const p of list) {
        notice(`baixando "${it.name}" ${++i}/${list.length}`);
        const res = await fetch(p.src);
        if (res.status !== 200) throw new Error(res.status);
        await cache.put(p.src, res);
        down.add(p.src);
        if (p.cover) await fetch(p.cover).catch(() => {});
      }
      if (it.cover) await fetch(it.cover).catch(() => {});
      if (!saved.includes(it.id)) saved.push(it.id);
      store();
      notice("");
    } catch (e) {
      notice(e.name === "QuotaExceededError" ? "sem espaço no celular" : "o download parou; toque em baixar de novo");
    }
    busy = false;
    done();
  }

  // todas as faixas de um item salvo, para não apagar o que outro ainda usa
  function sources(it) {
    if (it.kind === "album") return it.tracks.map((t) => t.file);
    if (it.kind === "file") return [it.file];
    if (it.kind !== "playlist") return [];
    const all = new Map(lib.flatMap((x) => (x.kind === "album" ? x.tracks : x.kind === "file" ? [x] : []).map((t) => [t.id, t.file])));
    return it.refs.map((id) => all.get(id)).filter(Boolean);
  }

  async function remove(it, tracks, done) {
    if (!confirm(`remover "${it.name}" do celular?`)) return;
    saved = saved.filter((id) => id !== it.id);
    store();
    const keep = new Set(lib.filter((x) => saved.includes(x.id)).flatMap(sources));
    const cache = await caches.open(MEDIA);
    for (const p of downloadable(tracks)) if (!keep.has(p.src)) await cache.delete(p.src);
    await scan();
    done();
  }

  // capa pequena em data: para a notificação do Android
  let lastCover = { src: null, data: "" };
  async function thumb(src) {
    if (src === lastCover.src) return lastCover.data;
    let data = "";
    if (src) {
      try {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 256;
        const side = Math.min(img.width, img.height);
        c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
        data = c.toDataURL("image/jpeg", 0.85);
      } catch {}
    }
    lastCover = { src, data };
    return data;
  }

  let latest = 0;

  window.api = {
    readOnly: true,
    fileUrl: (p) => p,
    async load() {
      try {
        const res = await fetch("/api/library");
        if (!res.ok) throw new Error(res.status);
        offline = res.headers.has("X-Offline");
        lib = await res.json();
        await scan();
        notice(offline ? "offline: só o que foi baixado toca" : "");
      } catch {
        notice("sem conexão com o PC. O radddio está aberto e o Tailscale ligado?");
      }
      return lib;
    },
    available: (p) => !offline || p.live || down.has(p.src),
    isDown,
    entries(it, tracks, done) {
      if (!downloadable(tracks).length) return [];
      return isDown(it, tracks)
        ? [["✓ baixado", () => remove(it, tracks, done)]]
        : offline ? [] : [["⭳ baixar", () => download(it, tracks, done)]];
    },
    // dentro do APK, window.RadddioAndroid mostra a notificação com os controles
    async nowPlaying(now) {
      if (!window.RadddioAndroid) return;
      const turn = ++latest;
      if (!now) return window.RadddioAndroid.stop();
      const cover = await thumb(now.cover);
      if (turn !== latest) return;
      window.RadddioAndroid.update(now.title, now.artist, now.album, cover, now.playing, now.position, now.duration);
    },
    controls(c) { ctl = c; window.radddio = c; },

    // o que só existe no desktop
    save: async () => {},
    watchScan: async () => [],
    pickFiles: async () => [],
    pickFolder: async () => [],
    pickTracks: async () => [],
    pickCover: async () => null,
    coverFromPath: async () => null,
    deleteAsset: async () => {},
    addFiles: async () => [],
    addTracks: async () => [],
    pathFor: () => "",
    onProgress: () => {},
  };

  document.addEventListener("visibilitychange", () => { if (!document.hidden) ctl?.reload(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();

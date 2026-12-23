(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const main = $("main");
  const audio = new Audio();
  audio.preload = "metadata";

  const TABS = [["all", "tudo"], ["album", "álbuns"], ["playlist", "playlists"], ["file", "faixas"], ["stream", "streams"], ["fav", "favoritos"], ["down", "baixados"]];
  const MEDIA = "radddio-baixados";
  const REPEATS = ["off", "all", "one"];
  const STATE_KEY = "radddio-mobile";

  let items = [];
  let P = new Map();   // id -> faixa tocável
  let ctx = [];        // lista em que a reprodução anda
  let queue = [];      // "tocar a seguir"
  let currentId = null;
  let cursor = null;
  let tab = "all";
  let error = "";
  let offline = false;      // PC fora de alcance
  let down = new Set();     // ids de faixas guardadas no aparelho
  let busy = "";            // progresso do download

  let state = { shuffle: false, repeat: "off", last: null, time: 0, ctx: [], saved: [] };
  try { Object.assign(state, JSON.parse(localStorage.getItem(STATE_KEY))); } catch {}
  const save = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch {} };

  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const fmt = (s) => (s > 0 && isFinite(s) ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") : "");

  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function coverNode(src, name) {
    const el = h("div", "cover");
    if (src) {
      const img = h("img");
      img.src = src;
      img.alt = "";
      img.loading = "lazy";
      el.append(img);
    } else el.textContent = name.trim().slice(0, 2).toLowerCase();
    return el;
  }

  /* ---------- dados ---------- */
  function index() {
    P = new Map();
    for (const it of items) {
      if (it.kind === "album") {
        for (const t of it.tracks)
          P.set(t.id, { id: t.id, name: t.name, artist: t.artist || it.artist, album: it.name, cover: it.cover, dur: t.dur, src: "/media/" + t.id });
      } else if (it.kind === "file" || it.kind === "stream") {
        const live = it.kind === "stream";
        P.set(it.id, { id: it.id, name: it.name, artist: it.artist, album: "", cover: it.cover, dur: it.dur, live, src: live ? it.url : "/media/" + it.id });
      }
    }
  }

  const tracksOf = (it) =>
    (it.kind === "album" ? it.tracks.map((t) => t.id) : it.kind === "playlist" ? it.refs : [it.id]).filter((id) => P.has(id));

  const coverOf = (it) => it.cover || (it.kind === "playlist" ? tracksOf(it).map((id) => P.get(id).cover).find(Boolean) || "" : "");

  async function refresh() {
    try {
      const res = await fetch("/api/library");
      if (!res.ok) throw new Error(res.status);
      offline = res.headers.has("X-Offline");
      items = await res.json();
      error = "";
      index();
      await scanDownloads();
    } catch {
      error = "sem conexão com o PC. O radddio está aberto e o Tailscale ligado?";
    }
    render();
  }

  /* ---------- offline ---------- */
  const available = (id) => P.has(id) && (!offline || down.has(id));
  const downloadable = (it) => tracksOf(it).filter((id) => !P.get(id).live);
  const isDown = (it) => downloadable(it).length > 0 && downloadable(it).every((id) => down.has(id));

  async function scanDownloads() {
    if (!window.caches) return;
    const keys = await (await caches.open(MEDIA)).keys();
    down = new Set(keys.map((r) => new URL(r.url).pathname.slice("/media/".length)));
  }

  async function download(it) {
    if (busy) return;
    const ids = downloadable(it).filter((id) => !down.has(id));
    let done = 0;
    let failed = "";
    navigator.storage?.persist?.(); // pede para o Android não apagar sozinho
    try {
      const cache = await caches.open(MEDIA);
      if (it.cover) await fetch(it.cover).catch(() => {});
      for (const id of ids) {
        busy = `baixando ${done + 1}/${ids.length}`;
        render();
        const res = await fetch("/media/" + id);
        if (res.status !== 200) throw new Error(res.status);
        await cache.put("/media/" + id, res);
        const cover = P.get(id).cover;
        if (cover) await fetch(cover).catch(() => {});
        down.add(id);
        done++;
      }
      if (!state.saved.includes(it.id)) state.saved.push(it.id);
      save();
    } catch (e) {
      failed = e.name === "QuotaExceededError" ? "sem espaço no celular" : "o download parou; toque em baixar de novo";
    }
    busy = "";
    render();
    if (failed) alert(failed);
  }

  async function removeDownload(it) {
    if (!confirm(`remover "${it.name}" do celular?`)) return;
    state.saved = state.saved.filter((id) => id !== it.id);
    save();
    // não apaga faixas que outro álbum ou playlist baixado ainda usa
    const keep = new Set(items.filter((x) => state.saved.includes(x.id)).flatMap(downloadable));
    const cache = await caches.open(MEDIA);
    for (const id of downloadable(it)) if (!keep.has(id)) await cache.delete("/media/" + id);
    await scanDownloads();
    render();
  }

  function downloadButton(it) {
    const done = isDown(it);
    const b = h("button", done ? "on" : "", busy || (done ? "✓ baixado" : "⭳ baixar"));
    b.disabled = !!busy || (offline && !done);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (done) removeDownload(it);
      else download(it);
    });
    return b;
  }

  /* ---------- telas ---------- */
  const openId = () => decodeURIComponent((/^#i\/(.+)$/.exec(location.hash) || [])[1] || "");

  function row(id, list, no) {
    const p = P.get(id);
    const el = h("div", "row" + (id === currentId ? " on" : "") + (available(id) || p.live ? "" : " off"));
    if (no) el.append(h("span", "no", no));
    const info = h("div", "info");
    info.append(h("div", "name", p.name), h("div", "sub", [down.has(id) ? "✓" : "", p.artist, fmt(p.dur)].filter(Boolean).join(" · ")));
    const add = h("button", "", "+fila");
    add.addEventListener("click", (e) => {
      e.stopPropagation();
      queue.push(id);
      add.textContent = "✓";
      setTimeout(() => (add.textContent = "+fila"), 1200);
      if (!currentId) next();
    });
    el.append(info, add);
    el.addEventListener("click", () => playFrom(list, id));
    return el;
  }

  function card(it) {
    const el = h("div", "card" + (tracksOf(it).includes(currentId) && it.kind !== "playlist" ? " on" : ""));
    const n = tracksOf(it).length;
    const sub = it.kind === "stream" ? "stream ao vivo" : it.kind === "file" ? it.artist || "faixa"
      : [it.kind === "album" ? it.artist : "playlist", n + (n === 1 ? " faixa" : " faixas")].filter(Boolean).join(" · ");
    el.append(coverNode(coverOf(it), it.name), h("div", "name", it.name), h("div", "sub", sub));
    if (it.kind === "file") el.append(downloadButton(it));
    el.addEventListener("click", () => {
      if (it.kind === "album" || it.kind === "playlist") location.hash = "i/" + encodeURIComponent(it.id);
      else playFrom(items.filter((x) => x.kind === it.kind).map((x) => x.id), it.id);
    });
    return el;
  }

  function render() {
    const open = items.find((x) => x.id === openId());
    const q = norm($("search").value.trim());
    $("back").hidden = !open;
    $("tabs").hidden = !!open;
    $("search").hidden = !!open;
    [...$("tabs").children].forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    const nodes = [];
    if (error) nodes.push(h("div", "empty", error));
    else if (offline) nodes.push(h("div", "notice", "offline: só o que foi baixado toca"));

    if (open) {
      const list = tracksOf(open);
      const head = h("div", "head");
      const info = h("div");
      const play = h("button", "on", "▶\uFE0E tocar");
      play.addEventListener("click", () => {
        const first = list.find(available);
        if (first) playFrom(list, first);
      });
      info.append(h("h1", "", open.name), h("div", "sub", [open.artist, open.year].filter(Boolean).join(" · ")), play, downloadButton(open));
      head.append(coverNode(coverOf(open), open.name), info);
      nodes.push(head, ...list.map((id, i) => row(id, list, i + 1)));
    } else {
      const found = items.filter((it) => {
        if (tab === "down") { if (!isDown(it)) return false; }
        else if (tab === "fav" ? !it.fav : tab !== "all" && it.kind !== tab) return false;
        const text = [it.name, it.artist, ...tracksOf(it).flatMap((id) => [P.get(id).name, P.get(id).artist])];
        return !q || norm(text.join(" ")).includes(q);
      });
      const grid = h("div", "grid");
      grid.append(...found.map(card));
      nodes.push(grid);
      if (!found.length && !error) nodes.push(h("div", "empty", "nada por aqui"));
    }
    main.replaceChildren(...nodes);
  }

  /* ---------- player ---------- */
  function paint() {
    const p = P.get(currentId);
    $("player").hidden = !p;
    $("shuffle").classList.toggle("on", state.shuffle);
    $("repeat").classList.toggle("on", state.repeat !== "off");
    $("repeat").textContent = state.repeat === "one" ? "repetir 1" : "repetir";
    $("toggle").textContent = audio.paused ? "▶\uFE0E" : "⏸\uFE0E";
    if (!p) return;
    $("p-name").textContent = p.name;
    $("p-sub").classList.remove("err");
    $("seek").disabled = !!p.live;
    paintTime();
  }

  function paintTime() {
    const p = P.get(currentId);
    if (!p || $("p-sub").classList.contains("err")) return;
    const d = audio.duration;
    const time = p.live ? "ao vivo" : [fmt(audio.currentTime) || "0:00", fmt(d)].filter(Boolean).join(" / ");
    $("p-sub").textContent = [time, p.artist].filter(Boolean).join(" · ");
    $("seek").value = d && isFinite(d) ? (audio.currentTime / d) * 1000 : 0;
  }

  function load(id) {
    const p = P.get(id);
    currentId = id;
    audio.src = p.src;
    state.last = id;
    state.time = 0;
    state.ctx = ctx;
    save();
    $("p-cover").replaceChildren(...coverNode(p.cover, p.name).childNodes);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: p.name, artist: p.artist || "radddio", album: p.album,
        artwork: p.cover ? [{ src: new URL(p.cover, location.href).href }] : [],
      });
    }
    paint();
  }

  function fail() {
    $("p-sub").textContent = "não foi possível tocar";
    $("p-sub").classList.add("err");
  }
  const play = () => audio.play().catch((e) => { if (e.name !== "AbortError") fail(); });

  function playItem(id) {
    load(id);
    play();
    render();
  }

  function playFrom(list, id) {
    ctx = list.slice();
    cursor = id;
    playItem(id);
  }

  function next(auto) {
    while (queue.length) {
      const id = queue.shift();
      if (available(id)) return playItem(id);
    }
    const list = ctx.filter((id) => available(id) || id === cursor);
    if (!list.length) return;
    let i = list.indexOf(cursor);
    if (state.shuffle && list.length > 1) {
      let j;
      do { j = Math.floor(Math.random() * list.length); } while (j === i);
      i = j;
    } else if (auto === true && i === list.length - 1 && state.repeat === "off") return;
    else i = (i + 1) % list.length;
    cursor = list[i];
    playItem(cursor);
  }

  function prev() {
    if (!P.get(currentId)?.live && audio.currentTime > 3) { audio.currentTime = 0; return; }
    const list = ctx.filter((id) => available(id) || id === cursor);
    if (!list.length) return;
    cursor = list[(Math.max(0, list.indexOf(cursor)) - 1 + list.length) % list.length];
    playItem(cursor);
  }

  function toggle() {
    const p = P.get(currentId);
    if (!p) return;
    if (!audio.paused) return audio.pause();
    if (p.live) audio.src = p.src; // volta ao vivo
    play();
  }

  audio.addEventListener("play", paint);
  audio.addEventListener("pause", paint);
  audio.addEventListener("error", fail);
  audio.addEventListener("loadedmetadata", paintTime);
  audio.addEventListener("timeupdate", () => {
    paintTime();
    if (audio.currentTime > 0 && !P.get(currentId)?.live && Math.abs(audio.currentTime - state.time) > 3) {
      state.time = audio.currentTime;
      save();
    }
  });
  audio.addEventListener("ended", () => {
    if (state.repeat === "one") { audio.currentTime = 0; play(); } else next(true);
  });

  $("toggle").addEventListener("click", toggle);
  $("next").addEventListener("click", () => next());
  $("prev").addEventListener("click", prev);
  $("shuffle").addEventListener("click", () => { state.shuffle = !state.shuffle; save(); paint(); });
  $("repeat").addEventListener("click", () => {
    state.repeat = REPEATS[(REPEATS.indexOf(state.repeat) + 1) % REPEATS.length];
    save();
    paint();
  });
  $("seek").addEventListener("input", (e) => {
    if (isFinite(audio.duration)) audio.currentTime = (e.target.value / 1000) * audio.duration;
  });
  $("search").addEventListener("input", render);
  $("back").addEventListener("click", () => history.back()); // o "voltar" do Android faz o mesmo
  addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

  if ("mediaSession" in navigator) {
    const on = (name, fn) => navigator.mediaSession.setActionHandler(name, fn);
    on("play", toggle);
    on("pause", () => audio.pause());
    on("previoustrack", prev);
    on("nexttrack", () => next());
    on("seekto", (d) => { if (isFinite(audio.duration)) audio.currentTime = d.seekTime; });
  }

  for (const [key, label] of TABS) {
    const b = h("button", "", label);
    b.dataset.tab = key;
    b.addEventListener("click", () => { tab = key; render(); });
    $("tabs").append(b);
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  refresh().then(() => {
    // retoma de onde parou, sem tocar sozinho
    if (currentId || !P.has(state.last)) return;
    ctx = state.ctx.filter((id) => P.has(id));
    cursor = state.last;
    const at = state.time;
    load(state.last);
    state.time = at;
    save();
    if (at && !P.get(currentId).live)
      audio.addEventListener("loadedmetadata", () => { if (currentId === state.last) audio.currentTime = at; }, { once: true });
  });
})();

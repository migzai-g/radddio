(() => {
  "use strict";

  const VOL_KEY = "radddio-vol";
  const STATE_KEY = "radddio-state";
  const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
  const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  const SLEEPS = [0, 15, 30, 60];
  const REPEATS = ["off", "all", "one"];
  const TABS = [
    ["home", "início"],
    ["all", "tudo"],
    ["album", "álbuns"],
    ["playlist", "playlists"],
    ["file", "faixas"],
    ["stream", "streams"],
    ["recent", "recentes"],
    ...(window.api.readOnly ? [["down", "baixados"]] : []),
  ];
  const SORTS = [
    ["manual", "manual"],
    ["name", "a-z"],
    ["added", "novos"],
    ["plays", "mais tocados"],
  ];

  const $ = (id) => document.getElementById(id);
  const grid = $("grid");
  // no celular (mobile/adapter.js) a biblioteca é somente leitura e existe o modo offline
  const RO = !!window.api.readOnly;
  const canPlay = (id) => P.has(id) && (window.api.available?.(P.get(id)) ?? true);
  const audio = new Audio();
  audio.preload = "metadata";

  /* ---------- estado ---------- */
  let items = [];
  let P = new Map();        // pid -> faixa tocável (faixa de álbum, faixa solta ou stream)
  let order = [];           // todos os pids, na ordem da biblioteca
  let currentId = null;     // pid tocando
  let ctx = [];             // lista em que a reprodução anda (álbum, playlist ou biblioteca)
  let ctxOwner = null;      // id do álbum/playlist dono do contexto (null = biblioteca)
  let ctxCursor = null;     // última faixa do contexto tocada
  let upNext = [];          // fila "a seguir", tem prioridade sobre o contexto
  let view = null;          // id do álbum/playlist aberto
  let query = "";
  let onlyFav = false;
  let history = [];
  let pendingSeek = null;
  let lastSave = 0;
  let sleepTimer = null;
  let sleepIdx = 0;
  let counted = false;
  let statusText = "";
  let statusErr = false;

  function readState() {
    try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch { return {}; }
  }
  const state = Object.assign(
    { shuffle: false, repeat: "off", speed: 1, lastId: null, lastTime: 0, lastOwner: null, tab: "all", sort: "manual", upNext: [] },
    readState()
  );
  state.tab = "home";
  if (!SORTS.some(([k]) => k === state.sort)) state.sort = "manual";
  if (!Array.isArray(state.upNext)) state.upNext = [];
  const saveState = () => {
    state.upNext = upNext;
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  };

  /* ---------- utilidades ---------- */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fileUrl = window.api.fileUrl || ((p) => "file://" + p.split("/").map(encodeURIComponent).join("/"));
  const find = (id) => items.find((x) => x.id === id);
  const cur = () => P.get(currentId) || null;
  const persist = () => window.api.save(items);
  let persistTimer = null;
  const persistSoon = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => { persistTimer = null; persist(); }, 2500);
  };
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function hbtn(label, title, fn, cls) {
    const b = h("button", cls || "", label);
    b.type = "button";
    if (title) b.title = title;
    b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); });
    return b;
  }

  /* ---------- ícones (svg, grade 24x24) ---------- */
  const fill = (d) => `<path fill="currentColor" stroke="none" d="${d}"/>`;
  const HEART = "M12 20.5s-8.5-4.9-8.5-11.1A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.8c0 6.2-8.5 11.1-8.5 11.1z";
  const ICONS = {
    play: fill("M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.500 4.74A1 1 0 0 0 8 5.6z"),
    pause: fill("M7 5h3.500v14H7zM13.500 5H17v14h-3.500z"),
    prev: fill("M6 5h2.500v14H6zM19 5.8v12.4a.8.8 0 0 1-1.25.66l-9-6.2a.8.8 0 0 1 0-1.32l9-6.2A.8.8 0 0 1 19 5.8z"),
    next: fill("M15.500 5H18v14h-2.500zM5 5.8v12.4a.8.8 0 0 0 1.25.66l9-6.2a.8.8 0 0 0 0-1.32l-9-6.2A.8.8 0 0 0 5 5.8z"),
    heart: `<path d="${HEART}"/>`,
    heartOn: `<path fill="currentColor" d="${HEART}"/>`,
    more: fill("M3.5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0zM10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0zM16.500 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0z"),
    open: '<path d="M9 5l7 7-7 7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  function icon(name, cls) {
    const s = document.createElement("span");
    s.className = "ic" + (cls ? " " + cls : "");
    s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return s;
  }
  const setIcon = (el, name) => el.replaceChildren(icon(name));
  function ibtn(name, title, fn, cls) {
    const b = hbtn("", title, fn, cls);
    b.setAttribute("aria-label", title);
    setIcon(b, name);
    return b;
  }

  setIcon($("p-prev"), "prev");
  setIcon($("p-next"), "next");
  setIcon($("p-toggle"), "play");
  setIcon($("btn-fav"), "heart");
  setIcon($("q-close"), "close");

  function menuBtn(entries) {
    const open = (x, y) => {
      document.querySelector(".menu")?.remove();
      const m = h("div", "menu");
      const close = () => {
        m.remove();
        removeEventListener("pointerdown", outside, true);
        removeEventListener("keydown", onKey, true);
        removeEventListener("wheel", close, true);
      };
      const outside = (e) => { if (!m.contains(e.target)) close(); };
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
      for (const [label, fn, cls] of entries) m.appendChild(hbtn(label, "", () => { close(); fn(); }, cls));
      document.body.appendChild(m);
      m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + "px";
      m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + "px";
      addEventListener("pointerdown", outside, true);
      addEventListener("keydown", onKey, true);
      addEventListener("wheel", close, true);
    };
    const b = ibtn("more", "mais opções (ou botão direito)", () => {
      const r = b.getBoundingClientRect();
      open(r.left, r.bottom + 4);
    }, "more");
    b.openAt = open;
    return b;
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  function fmt(s) {
    if (!isFinite(s)) return "0:00";
    s = Math.floor(s);
    const hr = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return hr ? `${hr}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  }

  function fmtLong(s) {
    s = Math.round(s);
    const hr = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return hr ? `${hr} h ${m} min` : `${Math.max(1, m)} min`;
  }

  const setFill = (input, pct) => input.style.setProperty("--p", pct + "%");

  /* ---------- índice de faixas ---------- */
  function rebuild() {
    P = new Map();
    order = [];
    for (const it of items) {
      if (it.kind === "album") {
        it.tracks.forEach((t, i) => {
          P.set(t.id, {
            pid: t.id, item: it, rec: t, name: t.name, artist: t.artist || it.artist || "",
            album: it.name, cover: it.cover, src: fileUrl(t.file), live: false, no: i + 1,
          });
          order.push(t.id);
        });
      } else if (it.kind === "file") {
        P.set(it.id, {
          pid: it.id, item: it, rec: it, name: it.name, artist: it.artist || "",
          album: "", cover: it.cover, src: fileUrl(it.file), live: false, no: 0,
        });
        order.push(it.id);
      } else if (it.kind === "stream") {
        P.set(it.id, {
          pid: it.id, item: it, rec: it, name: it.name, artist: "",
          album: "", cover: it.cover, src: it.url, live: true, no: 0,
        });
        order.push(it.id);
      }
    }
    // referências de playlists, fila e histórico que apontavam para faixas removidas
    for (const it of items) if (it.kind === "playlist") it.refs = it.refs.filter((id) => P.has(id));
    upNext = upNext.filter((id) => P.has(id));
    history = history.filter((id) => P.has(id));
    refreshCtx();
  }

  function refreshCtx() {
    const owner = ctxOwner && find(ctxOwner);
    if (owner) ctx = itemTracks(owner).map((p) => p.pid);
    else { ctxOwner = null; ctx = order.slice(); }
    if (!P.has(ctxCursor)) ctxCursor = ctx[0] || null;
  }

  function itemTracks(it) {
    if (it.kind === "album") return it.tracks.map((t) => P.get(t.id)).filter(Boolean);
    if (it.kind === "playlist") return it.refs.map((id) => P.get(id)).filter(Boolean);
    const p = P.get(it.id);
    return p ? [p] : [];
  }

  const hasTracks = (it) => it.kind === "album" || it.kind === "playlist";
  const sumDur = (list) => list.reduce((a, p) => a + ((p.rec && p.rec.dur) || 0), 0);

  function coverOf(it) {
    if (it.cover) return it.cover;
    if (it.kind === "playlist") {
      for (const id of it.refs) {
        const p = P.get(id);
        if (p && p.cover) return p.cover;
      }
    }
    return "";
  }

  function kindText(it) {
    if (it.kind === "stream") return "stream ao vivo";
    if (it.kind === "file") return (it.artist ? it.artist + " · " : "") + "faixa";
    const n = itemTracks(it).length;
    const base = plural(n, "faixa", "faixas");
    if (it.kind === "album") return [it.artist, it.year, base].filter(Boolean).join(" · ");
    return "playlist · " + base;
  }

  const isFav = (it) => !!it.fav || (it.kind === "album" && it.tracks.some((t) => t.fav));
  const itemPlays = (it) => (it.kind === "album" ? it.tracks.reduce((a, t) => a + (t.plays || 0), 0) : it.plays || 0);

  function searchText(it) {
    const parts = [it.name, it.artist, it.year];
    if (it.kind === "album") it.tracks.forEach((t) => parts.push(t.name, t.artist));
    if (it.kind === "playlist") itemTracks(it).forEach((p) => parts.push(p.name, p.artist));
    return norm(parts.filter(Boolean).join(" "));
  }

  function isActiveItem(it) {
    const c = cur();
    if (!c) return false;
    if (it.kind === "playlist") return ctxOwner === it.id;
    return c.item.id === it.id;
  }

  const filtering = () => !!query || onlyFav || !["all", "home"].includes(state.tab) || state.sort !== "manual";

  function visibleItems() {
    const list = items.filter((it) => {
      if (state.tab === "recent") { if (!it.last) return false; }
      else if (state.tab === "down") { if (!window.api.isDown(it, itemTracks(it))) return false; }
      else if (!["all", "home"].includes(state.tab) && it.kind !== state.tab) return false;
      if (onlyFav && !isFav(it)) return false;
      if (query && !searchText(it).includes(query)) return false;
      return true;
    });
    if (state.tab === "recent") list.sort((a, b) => (b.last || 0) - (a.last || 0));
    else if (state.sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "pt", { numeric: true, sensitivity: "base" }));
    else if (state.sort === "added") list.sort((a, b) => (b.added || 0) - (a.added || 0));
    else if (state.sort === "plays") list.sort((a, b) => itemPlays(b) - itemPlays(a));
    return list;
  }

  /* ---------- diálogos ---------- */
  function askName(title, value = "", placeholder = "") {
    return new Promise((resolve) => {
      const d = $("dlg-name");
      const inp = $("n-input");
      $("n-title").textContent = title;
      inp.value = value;
      inp.placeholder = placeholder;
      d.returnValue = "";
      const finish = () => {
        d.removeEventListener("close", finish);
        const v = inp.value.trim();
        resolve(d.returnValue === "ok" && v ? v : null);
      };
      d.addEventListener("close", finish);
      d.showModal();
      inp.focus();
      inp.select();
    });
  }
  $("n-cancel").addEventListener("click", () => $("dlg-name").close("cancel"));

  function askPlaylist() {
    return new Promise((resolve) => {
      const d = $("dlg-pick");
      const box = $("pk-list");
      box.innerHTML = "";
      d.returnValue = "";
      const mk = (label, val, cls) => {
        const b = h("button", "box pk " + (cls || ""), label);
        b.type = "button";
        b.addEventListener("click", () => d.close(val));
        box.appendChild(b);
      };
      mk("+ nova playlist", "__new", "primary");
      items.filter((x) => x.kind === "playlist").forEach((pl) => mk(pl.name, pl.id));
      const finish = () => {
        d.removeEventListener("close", finish);
        resolve(d.returnValue || null);
      };
      d.addEventListener("close", finish);
      d.showModal();
    });
  }
  $("pk-cancel").addEventListener("click", () => $("dlg-pick").close(""));

  /* ---------- render ---------- */
  function coverNode(it) {
    const el = h("div", "cover");
    const c = coverOf(it);
    if (c) {
      const img = h("img");
      img.src = fileUrl(c);
      img.alt = "";
      img.draggable = false;
      el.appendChild(img);
    } else {
      el.appendChild(h("span", "letter", (it.name || "?").trim().slice(0, 2).toLowerCase()));
    }
    return el;
  }

  function paintTabs() {
    const box = $("tabs");
    box.innerHTML = "";
    for (const [key, label] of TABS) {
      const n = key === "all" ? items.length : key === "recent" ? items.filter((x) => x.last).length : key === "down" ? items.filter((x) => window.api.isDown(x, itemTracks(x))).length : items.filter((x) => x.kind === key).length;
      const b = h("button", state.tab === key ? "on" : "", label);
      b.type = "button";
      b.setAttribute("role", "tab");
      if (n) b.appendChild(h("span", "n", String(n)));
      b.addEventListener("click", () => setTab(key));
      box.appendChild(b);
    }
    const s = SORTS.find(([k]) => k === state.sort);
    $("btn-sort").textContent = "ordem: " + s[1];
    $("btn-sort").classList.toggle("on", state.sort !== "manual");
    $("btn-sort").hidden = state.tab === "recent" || state.tab === "home";
    const pl = $("side-pl");
    pl.innerHTML = "";
    for (const it of items.filter((x) => x.kind === "playlist")) pl.appendChild(hbtn(it.name, it.name, () => openView(it.id)));
  }

  function setTab(key) {
    state.tab = key;
    saveState();
    if (view) view = null;
    render();
  }

  function render() {
    const showView = !!view && !!find(view);
    if (!showView) view = null;
    const showHome = !showView && state.tab === "home" && !query && !onlyFav && items.length > 0;
    $("home").hidden = !showHome;
    grid.hidden = showView || showHome;
    $("view").hidden = !showView;
    $("tabs").parentElement.hidden = false;
    if (showView) {
      $("empty").hidden = true;
      $("noresult").hidden = true;
      renderView();
    } else if (showHome) {
      paintTabs();
      $("empty").hidden = $("noresult").hidden = true;
      $("count").textContent = plural(items.length, "item", "itens");
      renderHome();
    } else {
      renderGrid();
    }
    if (!$("queue").hidden) renderQueue();
  }

  function renderHome() {
    const box = $("home");
    box.innerHTML = "";
    box.appendChild(h("h1", "", "Início"));
    const open = (it) => (hasTracks(it) ? openView(it.id) : playContext(order, it.id, null));
    const tile = (it) => {
      const b = h("button", "tile" + (isActiveItem(it) ? " active" : ""));
      const t = h("span", "t-text");
      t.append(h("span", "t-title", it.name), h("span", "t-sub", it.artist || TABS.find(([k]) => k === it.kind)?.[1] || ""));
      b.append(coverNode(it), t);
      b.addEventListener("click", () => open(it));
      return b;
    };
    const section = (title, list, cls) => {
      if (!list.length) return;
      const g = h("div", cls);
      g.append(...list.map(tile));
      box.append(h("h2", "", title), g);
    };

    const c = cur();
    if (c) {
      const hero = h("div", "hero");
      const info = h("div", "hero-info");
      info.append(h("span", "hero-now", audio.paused ? "Pausado" : "Tocando agora"), h("strong", "", c.name),
        h("span", "t-sub", [c.artist, c.album].filter(Boolean).join(", ")));
      const acts = h("div", "v-actions");
      if (c.item.kind === "album") acts.appendChild(hbtn("abrir álbum", "abrir álbum", goToCurrentAlbum, "box primary"));
      if (!RO) acts.appendChild(ibtn(c.item.fav ? "heartOn" : "heart", "favorito", () => toggleFavItem(c.item), "box fav-btn" + (c.item.fav ? " fav on" : "")));
      info.appendChild(acts);
      const art = h("div", "cover");
      if (c.cover) { const img = h("img"); img.src = fileUrl(c.cover); img.alt = ""; art.appendChild(img); }
      const next = h("div", "hero-next");
      const ids = [...upNext, ...followingCtx()].filter((id) => P.has(id)).slice(0, 3);
      if (ids.length) next.appendChild(h("span", "t-sub", "A seguir"));
      for (const id of ids) next.appendChild(hbtn(P.get(id).name, "tocar", () => playItem(id)));
      hero.append(art, info, next);
      box.appendChild(hero);
    }

    const recent = items.filter((x) => x.last).sort((a, b) => b.last - a.last);
    section("Voltar a ouvir", recent.slice(0, 4), "rows");
    section("Adicionados há pouco", [...items].sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 12), "shelf");
    section("Favoritos", items.filter(isFav).slice(0, 8), "rows");
  }

  function renderGrid() {
    grid.innerHTML = "";
    paintTabs();
    const vis = visibleItems();
    const f = filtering();
    $("empty").hidden = items.length > 0;
    $("noresult").hidden = !(items.length > 0 && vis.length === 0);
    $("count").textContent = !items.length
      ? ""
      : f
        ? `${vis.length} de ${items.length}`
        : plural(items.length, "item", "itens");

    vis.forEach((it) => {
      const active = isActiveItem(it);
      const card = h("div", `card ${it.kind}` + (active ? " active" : ""));
      card.draggable = !f && !RO; // reordenar só sem filtro nem ordenação, para não bagunçar a ordem
      card.tabIndex = 0;
      card.dataset.id = it.id;

      const container = hasTracks(it);
      const playing = active && !audio.paused;
      const cover = coverNode(it);
      const glyph = h("div", "glyph");
      setIcon(glyph, container ? "open" : playing ? "pause" : "play");
      cover.appendChild(glyph);
      cover.addEventListener("click", (e) => {
        if (e.target.closest(".tile-actions, .playbtn")) return;
        if (container) openView(it.id);
        else active ? toggle() : playContext(order, it.id, null);
      });

      const ids = () => itemTracks(it).map((p) => p.pid);
      const more = menuBtn(RO ? [
        ["tocar a seguir", () => enqueue(ids())],
        ...window.api.entries(it, itemTracks(it), render),
      ] : [
        [it.fav ? "tirar dos favoritos" : "favoritar", () => toggleFavItem(it)],
        ["tocar a seguir", () => enqueue(ids())],
        ...(it.kind !== "playlist" ? [["adicionar à playlist", () => addToPlaylist(ids())]] : []),
        ["escolher capa", () => chooseCover(it)],
        ["remover", () => remove(it.id), "del"],
      ]);
      const actions = h("div", "tile-actions");
      actions.append(more);
      cover.addEventListener("contextmenu", (e) => { e.preventDefault(); more.openAt(e.clientX, e.clientY); });
      cover.appendChild(actions);
      if (container) {
        cover.appendChild(ibtn(playing ? "pause" : "play", "tocar", () => (active ? toggle() : playOwner(it)), "playbtn"));
      }

      const caption = h("div", "caption");
      const name = h("div", "name", it.name);
      name.title = "duplo clique para renomear";
      name.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        startRename(name, it);
      });
      const kind = h("div", "kind");
      if (active) kind.appendChild(icon(audio.paused ? "pause" : "play"));
      if (it.fav) kind.appendChild(icon("heartOn"));
      kind.append(kindText(it));
      caption.append(name, kind);

      card.append(cover, caption);
      card.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.target !== card) return;
        if (container) openView(it.id);
        else active ? toggle() : playContext(order, it.id, null);
      });
      grid.appendChild(card);
    });
  }

  /* ---------- vista de álbum / playlist ---------- */
  function openView(id) {
    view = id;
    render();
    window.scrollTo(0, 0);
  }

  function closeView() {
    view = null;
    render();
  }

  function renderView() {
    const it = find(view);
    const box = $("view");
    box.innerHTML = "";
    paintTabs();
    const list = itemTracks(it);
    $("count").textContent = "";

    box.appendChild(hbtn("‹ biblioteca", "voltar (esc)", closeView, "box v-back"));

    const head = h("div", "v-head");
    const cv = h("div", "v-cover");
    cv.dataset.id = it.id;
    const c = coverOf(it);
    if (c) {
      const img = h("img");
      img.src = fileUrl(c);
      img.alt = "";
      cv.appendChild(img);
    } else {
      cv.appendChild(h("span", "letter", it.name.trim().slice(0, 2).toLowerCase()));
    }

    const info = h("div", "v-info");
    info.appendChild(h("div", "v-kind", it.kind === "album" ? "álbum" : "playlist"));
    const name = h("div", "v-name", it.name);
    name.title = "duplo clique para renomear";
    name.addEventListener("dblclick", () => startRename(name, it));
    const meta = [];
    if (it.kind === "album" && it.artist) meta.push(it.artist);
    if (it.kind === "album" && it.year) meta.push(it.year);
    meta.push(plural(list.length, "faixa", "faixas"));
    const total = sumDur(list);
    if (total) meta.push(fmtLong(total));
    info.append(name, h("div", "v-meta", meta.join(" · ")));

    const active = isActiveItem(it);
    const acts = h("div", "v-actions");
    acts.append(
      hbtn(active && !audio.paused ? "pause" : "tocar", "tocar tudo", () => (active ? toggle() : playOwner(it)), "box primary"),
      hbtn("aleatório", "tocar embaralhado", () => playOwner(it, true), "box"),
      hbtn("+ fila", "tocar a seguir", () => enqueue(list.map((p) => p.pid)), "box"),
    );
    if (RO) acts.append(...window.api.entries(it, list, render).map(([label, fn]) => hbtn(label, label, fn, "box")));
    else {
    if (it.kind === "album") acts.append(hbtn("+ faixas", "acrescentar faixas ao álbum", () => pickTracksInto(it), "box"));
    acts.append(
      hbtn("+ playlist", "adicionar tudo a uma playlist", () => addToPlaylist(list.map((p) => p.pid)), "box"),
      hbtn("capa", "escolher capa", () => chooseCover(it), "box"),
      hbtn("remover", "remover", () => remove(it.id), "box danger"),
    );
    }
    info.appendChild(acts);
    head.append(cv, info);
    box.appendChild(head);

    if (!list.length) {
      box.appendChild(h("div", "v-empty", it.kind === "playlist"
        ? "playlist vazia: use \"+pl\" em qualquer faixa ou álbum para adicionar"
        : "álbum vazio"));
      return;
    }

    const ol = h("div", "tracks");
    const canReorder = !RO;
    list.forEach((p, i) => {
      const playingRow = p.pid === currentId;
      const row = h("div", "trow" + (playingRow ? " active" : "") + (canPlay(p.pid) ? "" : " off"));
      row.draggable = canReorder;
      row.dataset.pid = p.pid;

      const num = h("div", "t-num");
      const n = h("span", "n", playingRow ? undefined : String(i + 1));
      if (playingRow) setIcon(n, audio.paused ? "pause" : "play");
      const g = h("span", "g");
      setIcon(g, playingRow && !audio.paused ? "pause" : "play");
      num.append(n, g);
      num.addEventListener("click", () => playTrackIn(it, p.pid));

      const main = h("div", "t-main");
      const title = h("div", "t-title", p.name);
      main.appendChild(title);
      const sub = it.kind === "playlist"
        ? [p.artist, p.album].filter(Boolean).join(" · ")
        : p.artist && p.artist !== it.artist ? p.artist : "";
      if (sub) main.appendChild(h("div", "t-sub", sub));

      const dur = h("div", "t-dur", p.rec.dur ? fmt(p.rec.dur) : "");

      const more = menuBtn(RO ? [["tocar a seguir", () => enqueue([p.pid])]] : [
        [p.rec.fav ? "tirar dos favoritos" : "favoritar", () => toggleFavRec(p.rec)],
        ["tocar a seguir", () => enqueue([p.pid])],
        ["adicionar à playlist", () => addToPlaylist([p.pid])],
        ...(it.kind === "album"
          ? [["renomear", () => startRename(title, p.rec, p)], ["apagar faixa", () => removeTrack(it, p.pid), "del"]]
          : [["tirar da playlist", () => removeFromPlaylist(it, p.pid), "del"]]),
      ]);
      const act = h("div", "t-actions");
      act.append(more);
      row.addEventListener("contextmenu", (e) => { e.preventDefault(); more.openAt(e.clientX, e.clientY); });
      row.append(num, main, dur, act);
      if (RO) row.addEventListener("click", (e) => {
        if (!e.target.closest("button, .t-num")) playTrackIn(it, p.pid);
      });
      else row.addEventListener("dblclick", (e) => {
        if (e.target.closest("button, [contenteditable='true']")) return;
        playTrackIn(it, p.pid);
      });
      ol.appendChild(row);
    });
    box.appendChild(ol);
  }

  function playTrackIn(it, pid) {
    if (pid === currentId && ctxOwner === it.id) return toggle();
    playContext(itemTracks(it).map((p) => p.pid), pid, it.id);
  }

  function playOwner(it, shuffled = false) {
    const list = itemTracks(it).map((p) => p.pid);
    if (!list.length) return toast("nada para tocar");
    if (shuffled) {
      state.shuffle = true;
      saveState();
      paintModes();
    }
    const start = shuffled ? list[Math.floor(Math.random() * list.length)] : list[0];
    playContext(list, start, it.id);
  }

  /* ---------- favoritos, renomear, capa ---------- */
  function toggleFavItem(it) {
    it.fav = !it.fav;
    persist();
    render();
  }

  function toggleFavRec(rec) {
    rec.fav = !rec.fav;
    persist();
    render();
    updatePlayer();
  }

  // obj: item ou faixa de álbum; p: a faixa tocável correspondente (para atualizar o player)
  function startRename(el, obj, p) {
    if (RO) return;
    el.contentEditable = "true";
    el.focus();
    document.getSelection().selectAllChildren(el);
    const finish = () => {
      el.contentEditable = "false";
      const v = el.textContent.trim();
      if (v) {
        obj.name = v.slice(0, 80);
        persist();
        rebuild();
        updatePlayer();
      }
      render();
    };
    el.addEventListener("blur", finish, { once: true });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      if (e.key === "Escape") { el.textContent = obj.name; el.blur(); }
      e.stopPropagation();
    });
  }

  async function chooseCover(it) {
    const path = await window.api.pickCover();
    if (path) await applyCover(it, path);
  }

  async function applyCover(it, newPath) {
    if (!it) return;
    if (it.cover) await window.api.deleteAsset(it.cover);
    it.cover = newPath;
    rebuild();
    await persist();
    render();
    updatePlayer();
  }

  /* ---------- remover ---------- */
  async function remove(id) {
    const it = find(id);
    if (!it) return;
    let msg = `remover "${it.name}"?`;
    if (it.kind === "file") msg = `remover "${it.name}"? a cópia guardada pelo radddio será apagada (o arquivo original não é tocado).`;
    if (it.kind === "album") msg = `remover o álbum "${it.name}" e suas ${it.tracks.length} faixas? as cópias guardadas pelo radddio serão apagadas (os arquivos originais não são tocados).`;
    if (it.kind === "playlist") msg = `apagar a playlist "${it.name}"? as faixas continuam na biblioteca.`;
    if (!confirm(msg)) return;

    const pids = itemTracks(it).map((p) => p.pid);
    if (it.kind !== "playlist" && (pids.includes(currentId) || (it.kind === "file" && id === currentId))) stop();
    if (it.kind === "playlist" && ctxOwner === id) ctxOwner = null;

    if (it.file) await window.api.deleteAsset(it.file);
    if (it.kind === "album") for (const t of it.tracks) await window.api.deleteAsset(t.file);
    if (it.cover) await window.api.deleteAsset(it.cover);
    items = items.filter((x) => x.id !== id);
    if (view === id) view = null;
    rebuild();
    await persist();
    render();
  }

  async function removeTrack(album, pid) {
    const t = album.tracks.find((x) => x.id === pid);
    if (!t) return;
    if (!confirm(`apagar a faixa "${t.name}"? a cópia guardada pelo radddio será apagada.`)) return;
    if (pid === currentId) stop();
    await window.api.deleteAsset(t.file);
    album.tracks = album.tracks.filter((x) => x.id !== pid);
    if (!album.tracks.length) {
      if (album.cover) await window.api.deleteAsset(album.cover);
      items = items.filter((x) => x.id !== album.id);
      view = null;
    }
    rebuild();
    await persist();
    render();
  }

  function removeFromPlaylist(pl, pid) {
    pl.refs = pl.refs.filter((x) => x !== pid);
    rebuild();
    persist();
    render();
  }

  /* ---------- busca, abas, ordenação ---------- */
  const search = $("search");
  search.addEventListener("input", () => {
    query = norm(search.value.trim());
    if (view) view = null;
    render();
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      search.value = "";
      query = "";
      render();
      search.blur();
    }
  });
  $("btn-fav").addEventListener("click", () => {
    onlyFav = !onlyFav;
    $("btn-fav").classList.toggle("on", onlyFav);
    if (view) view = null;
    render();
  });
  $("btn-sort").addEventListener("click", () => {
    const i = SORTS.findIndex(([k]) => k === state.sort);
    state.sort = SORTS[(i + 1) % SORTS.length][0];
    saveState();
    render();
  });

  /* ---------- adicionar ---------- */
  async function addNew(newItems) {
    if (!newItems.length) return;
    items.push(...newItems);
    rebuild();
    await persist();
    render();
    if (newItems.length === 1) {
      const it = newItems[0];
      toast(it.kind === "album" ? `álbum "${it.name}" · ${plural(it.tracks.length, "faixa", "faixas")}` : "adicionada");
    } else {
      const tracks = newItems.reduce((n, it) => n + (it.kind === "album" ? it.tracks.length : 1), 0);
      toast(`${plural(newItems.length, "item adicionado", "itens adicionados")} · ${plural(tracks, "faixa", "faixas")}`);
    }
    probeDurations();
  }

  async function addTracksTo(album, tracks) {
    if (!tracks.length) return;
    album.tracks.push(...tracks);
    album.tracks.forEach((t, i) => (t.no = i + 1));
    rebuild();
    await persist();
    render();
    toast(`${plural(tracks.length, "faixa adicionada", "faixas adicionadas")}`);
    probeDurations();
  }

  async function pickTracksInto(album) {
    await addTracksTo(album, await window.api.pickTracks());
  }

  $("btn-files").addEventListener("click", async () => addNew(await window.api.pickFiles()));
  $("btn-folder").addEventListener("click", async () => addNew(await window.api.pickFolder()));
  window.api.onProgress(({ done, total, label }) => {
    if (total > 1) toast(`importando ${done}/${total}  ${label || ""}`.trim());
  });

  const dlg = $("dlg");
  $("btn-stream").addEventListener("click", () => {
    $("f-name").value = "";
    $("f-url").value = "";
    dlg.showModal();
    $("f-name").focus();
  });
  $("f-cancel").addEventListener("click", () => dlg.close());
  $("form").addEventListener("submit", () => {
    const name = $("f-name").value.trim();
    const url = $("f-url").value.trim();
    if (!name || !url) return;
    addNew([{ id: uid(), kind: "stream", name, url, cover: "", added: Date.now() }]);
  });

  /* ---------- playlists ---------- */
  function newPlaylist(name, refs = []) {
    return { id: uid(), kind: "playlist", name, cover: "", refs, added: Date.now() };
  }

  $("btn-playlist").addEventListener("click", async () => {
    const name = await askName("nova playlist", "", "minha playlist");
    if (!name) return;
    const pl = newPlaylist(name);
    items.push(pl);
    rebuild();
    await persist();
    openView(pl.id);
  });

  async function addToPlaylist(pids) {
    pids = pids.filter((id) => P.has(id));
    if (!pids.length) return;
    const r = await askPlaylist();
    if (!r) return;
    let pl;
    if (r === "__new") {
      const name = await askName("nova playlist", "", "minha playlist");
      if (!name) return;
      pl = newPlaylist(name);
      items.push(pl);
    } else {
      pl = find(r);
    }
    if (!pl) return;
    const have = new Set(pl.refs);
    const add = pids.filter((id) => !have.has(id));
    pl.refs.push(...add);
    rebuild();
    await persist();
    render();
    toast(add.length ? `${plural(add.length, "faixa", "faixas")} em "${pl.name}"` : `já estava em "${pl.name}"`);
  }

  /* ---------- fila ---------- */
  function enqueue(pids) {
    pids = pids.filter((id) => P.has(id));
    if (!pids.length) return;
    upNext.push(...pids);
    saveState();
    toast(`${plural(pids.length, "faixa", "faixas")} na fila`);
    if (!$("queue").hidden) renderQueue();
  }

  function followingCtx() {
    const list = ctx.filter((id) => P.has(id));
    const i = list.indexOf(ctxCursor);
    return i >= 0 ? list.slice(i + 1) : list;
  }

  function renderQueue() {
    const body = $("q-body");
    body.innerHTML = "";
    const row = (p, cls, onClick, onRemove) => {
      const r = h("div", "q-row " + (cls || ""));
      const m = h("div", "q-main");
      m.appendChild(h("div", "q-title", p.name));
      const sub = [p.artist, p.album].filter(Boolean).join(" · ");
      if (sub) m.appendChild(h("div", "q-sub", sub));
      r.appendChild(m);
      if (onRemove) r.appendChild(ibtn("close", "tirar da fila", onRemove));
      r.addEventListener("click", onClick);
      body.appendChild(r);
    };

    body.appendChild(h("div", "q-sec", "tocando agora"));
    const now = cur();
    if (now) row(now, "now", () => toggle());
    else body.appendChild(h("div", "q-empty", "nada tocando"));

    body.appendChild(h("div", "q-sec", upNext.length ? `a seguir · ${upNext.length}` : "a seguir"));
    if (!upNext.length) body.appendChild(h("div", "q-empty", "vazio: use \"fila\" em uma faixa ou álbum"));
    upNext.forEach((pid, i) => {
      const p = P.get(pid);
      if (!p) return;
      row(p, "", () => { upNext.splice(i, 1); saveState(); playItem(pid, { fromQueue: true }); },
        () => { upNext.splice(i, 1); saveState(); renderQueue(); });
    });

    const after = followingCtx();
    const owner = ctxOwner && find(ctxOwner);
    body.appendChild(h("div", "q-sec", `${owner ? "depois, em " + owner.name : "depois, na biblioteca"}${state.shuffle ? " (aleatório ligado)" : ""}`));
    if (!after.length) body.appendChild(h("div", "q-empty", "fim da lista"));
    after.slice(0, 60).forEach((pid) => {
      const p = P.get(pid);
      if (p) row(p, "", () => playItem(pid));
    });
    if (after.length > 60) body.appendChild(h("div", "q-empty", `... e mais ${after.length - 60}`));
  }

  function toggleQueue(force) {
    const q = $("queue");
    q.hidden = force === undefined ? !q.hidden : !force;
    $("p-queue").classList.toggle("on", !q.hidden);
    document.body.classList.toggle("panel", !q.hidden);
    if (!q.hidden) renderQueue();
  }

  $("p-queue").addEventListener("click", () => toggleQueue());
  $("q-close").addEventListener("click", () => toggleQueue(false));
  $("q-clear").addEventListener("click", () => { upNext = []; saveState(); renderQueue(); });
  $("q-save").addEventListener("click", async () => {
    const now = cur();
    const pids = [...(now ? [now.pid] : []), ...upNext, ...followingCtx()].filter((id, i, a) => P.has(id) && a.indexOf(id) === i);
    if (!pids.length) return toast("nada para salvar");
    const name = await askName("salvar fila como playlist", "", "minha playlist");
    if (!name) return;
    items.push(newPlaylist(name, pids.slice(0, 500)));
    rebuild();
    await persist();
    render();
    toast(`playlist "${name}" criada`);
  });

  /* ---------- arrastar: reordenar ---------- */
  let dragEl = null;

  grid.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    dragEl = card;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/x-radddio", card.dataset.id);
    requestAnimationFrame(() => card.classList.add("dragging"));
  });

  grid.addEventListener("dragover", (e) => {
    if (!dragEl || !dragEl.classList.contains("card")) return;
    e.preventDefault();
    const over = e.target.closest(".card");
    if (!over || over === dragEl) return;
    const r = over.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    grid.insertBefore(dragEl, after ? over.nextSibling : over);
  });

  grid.addEventListener("dragend", () => {
    if (!dragEl) return;
    dragEl.classList.remove("dragging");
    dragEl = null;
    const ids = [...grid.querySelectorAll(".card")].map((c) => c.dataset.id);
    items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    rebuild();
    persist();
  });

  // reordenar faixas dentro de um álbum ou playlist
  const viewBox = $("view");

  viewBox.addEventListener("dragstart", (e) => {
    const row = e.target.closest(".trow");
    if (!row) return;
    dragEl = row;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/x-radddio", row.dataset.pid);
    requestAnimationFrame(() => row.classList.add("dragging"));
  });

  viewBox.addEventListener("dragover", (e) => {
    if (!dragEl || !dragEl.classList.contains("trow")) return;
    e.preventDefault();
    const over = e.target.closest(".trow");
    if (!over || over === dragEl) return;
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(dragEl, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
  });

  viewBox.addEventListener("dragend", () => {
    if (!dragEl) return;
    dragEl.classList.remove("dragging");
    dragEl = null;
    const it = find(view);
    if (!it) return;
    const ids = [...viewBox.querySelectorAll(".trow")].map((r) => r.dataset.pid);
    if (it.kind === "album") {
      it.tracks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      it.tracks.forEach((t, i) => (t.no = i + 1));
    } else {
      it.refs.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
    }
    rebuild();
    persist();
    render();
  });

  /* ---------- arrastar: soltar arquivos do sistema ---------- */
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  let targetEl = null;

  function setTarget(el) {
    if (targetEl === el) return;
    targetEl?.classList.remove("cover-target");
    targetEl = el;
    targetEl?.classList.add("cover-target");
    document.body.classList.toggle("over-card", !!el);
  }

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (dragEl || !hasFiles(e)) return;
    document.body.classList.add("dropping");
    setTarget(e.target.closest?.(".card, .v-cover") || null);
  });

  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null) {
      document.body.classList.remove("dropping");
      setTarget(null);
    }
  });

  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    document.body.classList.remove("dropping");
    const target = e.target.closest?.(".card, .v-cover");
    setTarget(null);
    if (dragEl || !hasFiles(e)) return;

    const paths = [...e.dataTransfer.files].map((f) => window.api.pathFor(f)).filter(Boolean);
    const images = paths.filter((p) => IMAGE_EXT.test(p));
    const rest = paths.filter((p) => !IMAGE_EXT.test(p)); // áudios e pastas

    if (images.length) {
      if (target) {
        const copied = await window.api.coverFromPath(images[0]);
        if (copied) await applyCover(find(target.dataset.id), copied);
      } else {
        toast("solte a imagem em cima de um item");
      }
    }
    if (rest.length) {
      const album = view && find(view);
      if (album && album.kind === "album") {
        const tracks = await window.api.addTracks(rest);
        if (tracks.length) await addTracksTo(album, tracks);
        else if (!images.length) toast("nenhum áudio encontrado");
      } else if (album) {
        toast("playlists usam faixas que já estão na biblioteca");
      } else {
        const added = await window.api.addFiles(rest);
        if (added.length) await addNew(added);
        else if (!images.length) toast("nenhum áudio encontrado");
      }
    }
  });

  /* ---------- player ---------- */
  function setStatus(text, err = false) {
    statusText = text;
    statusErr = err;
    paintStatus();
  }

  function paintStatus() {
    const c = cur();
    const parts = [];
    if (c && c.artist) parts.push(c.artist);
    if (statusText) parts.push(statusText);
    const el = $("p-status");
    el.textContent = parts.join(" · ");
    if (c && c.rec.fav) el.prepend(icon("heartOn"));
    el.classList.toggle("err", statusErr);
  }

  function applySpeed() {
    const rate = cur()?.live ? 1 : state.speed;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    $("p-speed").textContent = state.speed + "x";
    $("p-speed").classList.toggle("on", state.speed !== 1);
  }

  function playContext(list, pid, owner) {
    ctx = list.slice();
    ctxOwner = owner || null;
    ctxCursor = pid;
    playItem(pid);
  }

  function playItem(pid, opts = {}) {
    const p = P.get(pid);
    if (!p) return;
    currentId = pid;
    pendingSeek = null;
    counted = false;
    if (!opts.fromQueue && ctx.includes(pid)) ctxCursor = pid;
    if (!opts.fromHistory && history[history.length - 1] !== pid) {
      history.push(pid);
      if (history.length > 50) history.shift();
    }
    state.lastId = pid;
    state.lastTime = 0;
    state.lastOwner = ctxOwner;
    saveState();
    audio.src = p.src;
    applySpeed();
    $("player").classList.toggle("live", p.live);
    setFill($("p-seek"), 0);
    $("p-seek").value = 0;
    $("p-time").textContent = "0:00 / 0:00";
    setStatus("carregando...");
    audio.play().catch(() => setStatus("não foi possível tocar", true));
    updatePlayer();
    render();
  }

  function toggle() {
    if (!currentId) {
      const first = order[0];
      if (first) playContext(order, first, null);
      return;
    }
    const c = cur();
    if (!audio.paused) return audio.pause();
    if (c && c.live) audio.src = c.src; // volta ao vivo, sem buffer antigo
    audio.play().catch(() => setStatus("não foi possível tocar", true));
  }

  function stop() {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    currentId = null;
    pendingSeek = null;
    state.lastId = null;
    state.lastTime = 0;
    saveState();
    $("player").hidden = true;
    toggleQueue(false);
    document.title = "radddio";
  }

  function neighbor(dir) {
    const list = ctx.filter((id) => canPlay(id) || id === ctxCursor);
    if (!list.length) return order.find(canPlay) || null;
    if (state.shuffle && dir > 0 && list.length > 1) {
      let id;
      do { id = list[Math.floor(Math.random() * list.length)]; } while (id === currentId);
      return id;
    }
    const i = list.indexOf(ctxCursor);
    if (i === -1) return list[0];
    return list[(i + dir + list.length) % list.length];
  }

  function step(dir, auto = false) {
    if (dir > 0) {
      while (upNext.length) {
        const id = upNext.shift();
        saveState();
        if (canPlay(id)) return playItem(id, { fromQueue: true });
      }
    }
    if (dir < 0) {
      // como em qualquer player: depois de uns segundos, "anterior" volta ao começo da faixa
      if (!auto && !cur()?.live && audio.currentTime > 3) { audio.currentTime = 0; return; }
      if (state.shuffle && history.length > 1) {
        history.pop();
        return playItem(history[history.length - 1], { fromHistory: true });
      }
    }
    const id = neighbor(dir);
    if (id) playItem(id);
  }

  function updatePlayer() {
    const c = cur();
    if (!c) return;
    $("player").hidden = false;
    $("p-name").textContent = c.name;
    $("p-info").classList.toggle("link", c.item.kind === "album");
    $("p-info").title = c.item.kind === "album" ? "ir para o álbum (g)" : "";
    const el = $("p-cover");
    el.innerHTML = "";
    if (c.cover) {
      const img = h("img");
      img.src = fileUrl(c.cover);
      img.alt = "";
      el.appendChild(img);
    } else {
      el.textContent = c.name.trim().slice(0, 2).toLowerCase();
    }
    paintStatus();
    document.title = (c.artist ? c.artist + " — " : "") + c.name + " · radddio";
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: c.name,
        artist: c.artist || "radddio",
        album: c.album || "",
        artwork: c.cover ? [{ src: fileUrl(c.cover) }] : [],
      });
    }
  }

  function goToCurrentAlbum() {
    const c = cur();
    if (c && c.item.kind === "album") openView(c.item.id);
  }
  $("p-info").addEventListener("click", goToCurrentAlbum);

  function rememberPosition() {
    const c = cur();
    if (!c || pendingSeek !== null || c.live) return;
    if (!isFinite(audio.duration)) return;
    state.lastTime = audio.currentTime;
    saveState();
  }

  // conta uma execução depois de 30 s (ou metade da faixa), para "recentes" e "mais tocados"
  function countPlay() {
    const c = cur();
    if (!c || counted) return;
    const need = isFinite(audio.duration) && audio.duration > 0 ? Math.min(30, audio.duration / 2) : 30;
    if (audio.currentTime < need) return;
    counted = true;
    const now = Date.now();
    c.rec.plays = (c.rec.plays || 0) + 1;
    c.rec.last = now;
    c.item.last = now;
    persistSoon();
  }

  audio.addEventListener("playing", () => {
    setStatus(cur()?.live ? "ao vivo" : "tocando");
    setIcon($("p-toggle"), "pause");
    render();
  });
  audio.addEventListener("pause", () => {
    if (currentId && !audio.ended) setStatus("pausado");
    setIcon($("p-toggle"), "play");
    rememberPosition();
    render();
  });
  audio.addEventListener("waiting", () => setStatus("buffering..."));
  audio.addEventListener("error", () => currentId && setStatus("arquivo ou stream indisponível", true));
  audio.addEventListener("ended", () => {
    if (state.repeat === "one") {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    if (!upNext.length) {
      const list = ctx.filter((id) => P.has(id));
      if (state.repeat === "off" && !state.shuffle && list.indexOf(ctxCursor) === list.length - 1) {
        setStatus("fim da lista");
        return;
      }
    }
    step(1, true);
  });

  const seek = $("p-seek");
  let seeking = false;
  let lastPos = 0;

  function paintTime(cur) {
    $("p-time").textContent = `${fmt(cur)} / ${fmt(audio.duration)}`;
  }

  audio.addEventListener("timeupdate", () => {
    if (!seeking && isFinite(audio.duration) && audio.duration) {
      const pct = (audio.currentTime / audio.duration) * 100;
      seek.value = pct * 10;
      setFill(seek, pct);
      paintTime(audio.currentTime);
    }
    countPlay();
    if (!seeking && Date.now() - lastSave > 5000) {
      lastSave = Date.now();
      rememberPosition();
    }
    if ("mediaSession" in navigator && Date.now() - lastPos > 1000 && isFinite(audio.duration) && audio.duration > 0) {
      lastPos = Date.now();
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(audio.currentTime, audio.duration),
        });
      } catch {}
    }
  });
  audio.addEventListener("loadedmetadata", () => {
    const c = cur();
    // a duração real vem de graça quando a faixa carrega
    if (c && !c.live && isFinite(audio.duration) && audio.duration > 0 && !(c.rec.dur > 0)) {
      c.rec.dur = audio.duration;
      persistSoon();
    }
    if (pendingSeek !== null) {
      if (pendingSeek > 0 && pendingSeek < audio.duration - 2) audio.currentTime = pendingSeek;
      pendingSeek = null;
    }
    paintTime(audio.currentTime);
  });
  seek.addEventListener("input", () => {
    seeking = true;
    setFill(seek, seek.value / 10);
    if (isFinite(audio.duration)) paintTime((seek.value / 1000) * audio.duration);
  });
  seek.addEventListener("change", () => {
    if (isFinite(audio.duration)) audio.currentTime = (seek.value / 1000) * audio.duration;
    seeking = false;
  });
  window.addEventListener("beforeunload", () => {
    rememberPosition();
    if (persistTimer) persist();
  });

  $("p-toggle").addEventListener("click", toggle);
  $("p-prev").addEventListener("click", () => step(-1));
  $("p-next").addEventListener("click", () => step(1));

  function skip(sec) {
    if (cur()?.live || !isFinite(audio.duration)) return;
    audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + sec));
  }

  /* ---------- modos: aleatório, repetir, velocidade, timer ---------- */
  function paintModes() {
    $("p-shuffle").classList.toggle("on", state.shuffle);
    $("p-repeat").textContent = "repeat: " + state.repeat;
    $("p-repeat").classList.toggle("on", state.repeat !== "off");
  }
  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    saveState();
    paintModes();
    toast(state.shuffle ? "aleatório ligado" : "aleatório desligado");
    if (!$("queue").hidden) renderQueue();
  }
  function cycleRepeat() {
    state.repeat = REPEATS[(REPEATS.indexOf(state.repeat) + 1) % REPEATS.length];
    saveState();
    paintModes();
  }
  function cycleSpeed() {
    state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length];
    saveState();
    applySpeed();
  }
  function setSleep(i) {
    sleepIdx = i;
    clearTimeout(sleepTimer);
    const m = SLEEPS[i];
    $("p-sleep").textContent = m ? `sleep ${m}m` : "sleep";
    $("p-sleep").classList.toggle("on", !!m);
    if (m) {
      sleepTimer = setTimeout(() => {
        audio.pause();
        setSleep(0);
        toast("timer: pausado");
      }, m * 60000);
    }
  }
  function cycleSleep() {
    const next = (sleepIdx + 1) % SLEEPS.length;
    setSleep(next);
    if (next) toast(`pausa em ${SLEEPS[next]} min`);
  }

  $("p-shuffle").addEventListener("click", toggleShuffle);
  $("p-repeat").addEventListener("click", cycleRepeat);
  $("p-speed").addEventListener("click", cycleSpeed);
  $("p-sleep").addEventListener("click", cycleSleep);

  /* ---------- volume e teclas de mídia ---------- */
  const vol = $("p-volume");
  const setVol = (v) => {
    v = Math.min(1, Math.max(0, v));
    vol.value = v;
    audio.volume = v;
    setFill(vol, v * 100);
    localStorage.setItem(VOL_KEY, v);
  };
  setVol(parseFloat(localStorage.getItem(VOL_KEY) ?? "0.8"));
  vol.addEventListener("input", () => setVol(+vol.value));

  if ("mediaSession" in navigator) {
    const handlers = {
      play: toggle,
      pause: toggle,
      previoustrack: () => step(-1),
      nexttrack: () => step(1),
      seekbackward: () => skip(-10),
      seekforward: () => skip(10),
      seekto: (d) => { if (isFinite(audio.duration) && d.seekTime != null) audio.currentTime = d.seekTime; },
    };
    for (const [k, fn] of Object.entries(handlers)) {
      try { navigator.mediaSession.setActionHandler(k, fn); } catch {}
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, dialog, [contenteditable='true']")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === "BUTTON" && e.key === " ") return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight") { e.shiftKey ? skip(10) : step(1); }
    else if (e.key === "ArrowLeft") { e.shiftKey ? skip(-10) : step(-1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setVol(+vol.value + 0.05); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setVol(+vol.value - 0.05); }
    else if (e.key === "/") { e.preventDefault(); search.focus(); search.select(); }
    else if (e.key === "Escape") {
      if (!$("queue").hidden && innerWidth < 1200) toggleQueue(false);
      else if (view) closeView();
    }
    else if (e.key === "Backspace" && view) { e.preventDefault(); closeView(); }
    else if (e.key === "s") toggleShuffle();
    else if (e.key === "r") cycleRepeat();
    else if (e.key === "q" && currentId) toggleQueue();
    else if (e.key === "g") goToCurrentAlbum();
    else if (e.key === "m") {
      audio.muted = !audio.muted;
      toast(audio.muted ? "mudo" : "som ligado");
    }
    else if (e.key === "f" && currentId) toggleFavRec(cur().rec);
    else if (/^[0-9]$/.test(e.key) && !cur()?.live && isFinite(audio.duration)) {
      audio.currentTime = (audio.duration * +e.key) / 10;
    }
  });

  /* ---------- celular ---------- */
  if (RO) {
    const tell = () => {
      const c = cur();
      window.api.nowPlaying(c && {
        title: c.name, artist: c.artist, album: c.album, cover: c.cover, playing: !audio.paused,
        position: audio.currentTime || 0, duration: c.live || !isFinite(audio.duration) ? 0 : audio.duration,
      });
    };
    for (const ev of ["playing", "pause", "seeked", "loadedmetadata", "emptied"]) audio.addEventListener(ev, tell);
    window.api.controls({
      play: () => audio.paused && toggle(),
      pause: () => audio.pause(),
      prev: () => step(-1),
      next: () => step(1),
      seek: (s) => { if (isFinite(audio.duration)) audio.currentTime = s; },
      // botão voltar do Android; false = pode sair do app
      back: () => {
        const menu = document.querySelector(".menu");
        const dialog = document.querySelector("dialog[open]");
        if (menu) menu.remove();
        else if (dialog) dialog.close();
        else if (!$("queue").hidden) toggleQueue(false);
        else if (view) closeView();
        else if (state.tab !== "home") setTab("home");
        else return false;
        return true;
      },
      reload: async () => {
        items = await window.api.load();
        rebuild();
        render();
      },
    });
  }

  /* ---------- durações em segundo plano ---------- */
  // tags não trazem a duração; lemos os metadados das faixas de álbum uma vez e guardamos
  let probing = false;

  function probeOne(a, url) {
    return new Promise((resolve) => {
      const t = setTimeout(() => finish(0), 6000);
      const finish = (v) => {
        clearTimeout(t);
        a.onloadedmetadata = a.onerror = null;
        resolve(v);
      };
      a.onloadedmetadata = () => finish(isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => finish(0);
      a.src = url;
    });
  }

  async function probeDurations() {
    if (probing || RO) return;
    probing = true;
    try {
      const a = new Audio();
      a.preload = "metadata";
      let changed = false;
      for (const it of items) {
        if (it.kind !== "album") continue;
        let albumChanged = false;
        for (const t of it.tracks) {
          if (t.dur > 0 || t.durFail) continue;
          const d = await probeOne(a, fileUrl(t.file));
          if (d) t.dur = d; else t.durFail = true;
          albumChanged = changed = true;
        }
        const editing = document.activeElement && document.activeElement.isContentEditable;
        if (albumChanged && view === it.id && !editing) render();
      }
      a.removeAttribute("src");
      if (changed) persistSoon();
    } finally {
      probing = false;
    }
  }

  /* ---------- início ---------- */
  (async () => {
    items = await window.api.load();
    upNext = state.upNext.slice();
    rebuild();
    $("btn-fav").classList.toggle("on", onlyFav);
    paintModes();
    applySpeed();

    // retoma de onde parou (sem tocar sozinho)
    const last = state.lastId && P.get(state.lastId);
    if (last) {
      currentId = last.pid;
      if (state.lastOwner && find(state.lastOwner)) ctxOwner = state.lastOwner;
      refreshCtx();
      ctxCursor = ctx.includes(last.pid) ? last.pid : ctxCursor;
      history = [last.pid];
      $("player").classList.toggle("live", last.live);
      if (!last.live) {
        pendingSeek = state.lastTime || 0;
        audio.src = last.src;
      }
      applySpeed();
      setStatus("pausado");
      setIcon($("p-toggle"), "play");
      updatePlayer();
    }
    toggleQueue(innerWidth >= 1200);
    render();
    probeDurations();

    // downloads do Nicotine+
    const check = async () => {
      try { await addNew(await window.api.watchScan()); } catch (e) { console.error(e); }
    };
    check();
    setInterval(check, 15000);
  })();
})();

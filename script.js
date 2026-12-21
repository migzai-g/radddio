(() => {
  const VOL_KEY = "radddio-vol";
  const STATE_KEY = "radddio-state";
  const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
  const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  const SLEEPS = [0, 15, 30, 60];
  const REPEATS = ["off", "all", "one"];

  const $ = (id) => document.getElementById(id);
  const grid = $("grid");
  const audio = new Audio();
  audio.preload = "metadata";

  let items = [];
  let currentId = null;
  let query = "";
  let onlyFav = false;
  let history = [];
  let pendingSeek = null;
  let lastSave = 0;
  let sleepTimer = null;
  let sleepIdx = 0;

  function readState() {
    try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch { return {}; }
  }
  const state = Object.assign(
    { shuffle: false, repeat: "off", speed: 1, lastId: null, lastTime: 0 },
    readState()
  );
  const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fileUrl = (p) => "file://" + p.split("/").map(encodeURIComponent).join("/");
  const find = (id) => items.find((x) => x.id === id);
  const persist = () => window.api.save(items);
  const isStream = (it) => !!it && it.kind === "stream";
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtering = () => !!query || onlyFav;
  const visibleItems = () =>
    items.filter((it) => (!onlyFav || it.fav) && (!query || norm(it.name).includes(query)));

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
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  }

  const setFill = (input, pct) => input.style.setProperty("--p", pct + "%");

  /* ---------- render ---------- */
  function coverNode(it) {
    const el = document.createElement("div");
    el.className = "cover";
    if (it.cover) {
      const img = document.createElement("img");
      img.src = fileUrl(it.cover);
      img.alt = "";
      img.draggable = false;
      el.appendChild(img);
    } else {
      const l = document.createElement("span");
      l.className = "letter";
      l.textContent = (it.name || "?").trim().slice(0, 2).toLowerCase();
      el.appendChild(l);
    }
    return el;
  }

  function render() {
    grid.innerHTML = "";
    const vis = visibleItems();
    const f = filtering();
    $("empty").hidden = items.length > 0;
    $("noresult").hidden = !(items.length > 0 && vis.length === 0);
    $("count").textContent = !items.length
      ? ""
      : f
        ? `${vis.length} de ${items.length}`
        : `${items.length} ${items.length === 1 ? "item" : "itens"}`;

    vis.forEach((it) => {
      const active = it.id === currentId;
      const card = document.createElement("div");
      card.className = "card" + (active ? " active" : "");
      card.draggable = !f; // reordenar só sem filtro, para não bagunçar a ordem
      card.tabIndex = 0;
      card.dataset.id = it.id;

      const cover = coverNode(it);
      const glyph = document.createElement("div");
      glyph.className = "glyph";
      glyph.textContent = active && !audio.paused ? "❚❚" : "▶";
      cover.appendChild(glyph);
      cover.addEventListener("click", (e) => {
        if (e.target.closest(".tile-actions")) return;
        active ? toggle() : playItem(it.id);
      });

      const actions = document.createElement("div");
      actions.className = "tile-actions";
      const fav = document.createElement("button");
      fav.className = "fav" + (it.fav ? " on" : "");
      fav.textContent = it.fav ? "★" : "☆";
      fav.title = "favorito";
      fav.addEventListener("click", (e) => { e.stopPropagation(); toggleFav(it.id); });
      const cov = document.createElement("button");
      cov.textContent = "capa";
      cov.addEventListener("click", (e) => { e.stopPropagation(); chooseCover(it.id); });
      const del = document.createElement("button");
      del.className = "del";
      del.textContent = "remover";
      del.addEventListener("click", (e) => { e.stopPropagation(); remove(it.id); });
      actions.append(fav, cov, del);
      cover.appendChild(actions);

      const caption = document.createElement("div");
      caption.className = "caption";
      const name = document.createElement("div");
      name.className = "name";
      name.textContent = it.name;
      name.title = "duplo clique para renomear";
      name.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        startRename(name, it);
      });
      const kind = document.createElement("div");
      kind.className = "kind";
      const mark = active ? (audio.paused ? "❚❚ " : "● ") : "";
      kind.textContent = mark + (it.fav ? "★ " : "") + (isStream(it) ? "stream ao vivo" : "arquivo");
      caption.append(name, kind);

      card.append(cover, caption);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target === card) active ? toggle() : playItem(it.id);
      });
      grid.appendChild(card);
    });
  }

  function toggleFav(id) {
    const it = find(id);
    if (!it) return;
    it.fav = !it.fav;
    persist();
    render();
  }

  function startRename(el, it) {
    el.contentEditable = "true";
    el.focus();
    document.getSelection().selectAllChildren(el);
    const finish = () => {
      el.contentEditable = "false";
      const v = el.textContent.trim();
      if (v) {
        it.name = v.slice(0, 80);
        persist();
        if (it.id === currentId) updatePlayer();
      }
      render();
    };
    el.addEventListener("blur", finish, { once: true });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      if (e.key === "Escape") { el.textContent = it.name; el.blur(); }
      e.stopPropagation();
    });
  }

  async function chooseCover(id) {
    const it = find(id);
    const path = await window.api.pickCover();
    if (path) await applyCover(it, path);
  }

  async function applyCover(it, newPath) {
    if (it.cover) await window.api.deleteAsset(it.cover);
    it.cover = newPath;
    await persist();
    render();
    if (it.id === currentId) updatePlayer();
  }

  async function remove(id) {
    const it = find(id);
    if (!it) return;
    const msg = it.kind === "file"
      ? `remover "${it.name}"? a cópia guardada pelo radddio será apagada (o arquivo original não é tocado).`
      : `remover "${it.name}"?`;
    if (!confirm(msg)) return;
    if (id === currentId) stop();
    if (it.file) await window.api.deleteAsset(it.file);
    if (it.cover) await window.api.deleteAsset(it.cover);
    items = items.filter((x) => x.id !== id);
    history = history.filter((x) => x !== id);
    await persist();
    render();
  }

  /* ---------- busca e filtro ---------- */
  const search = $("search");
  search.addEventListener("input", () => {
    query = norm(search.value.trim());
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
    render();
  });

  /* ---------- adicionar ---------- */
  async function addNew(newItems) {
    if (!newItems.length) return;
    items.push(...newItems);
    await persist();
    render();
    toast(`${newItems.length} ${newItems.length === 1 ? "adicionada" : "adicionadas"}`);
  }

  $("btn-files").addEventListener("click", async () => addNew(await window.api.pickFiles()));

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
    addNew([{ id: uid(), kind: "stream", name, url, cover: "" }]);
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
    if (!dragEl) return;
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
    const order = [...grid.querySelectorAll(".card")].map((c) => c.dataset.id);
    items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    persist();
  });

  /* ---------- arrastar: soltar arquivos do sistema ---------- */
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  let targetCard = null;

  function setTarget(card) {
    if (targetCard === card) return;
    targetCard?.classList.remove("cover-target");
    targetCard = card;
    targetCard?.classList.add("cover-target");
    document.body.classList.toggle("over-card", !!card);
  }

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (dragEl || !hasFiles(e)) return;
    document.body.classList.add("dropping");
    setTarget(e.target.closest?.(".card") || null);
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
    const card = e.target.closest?.(".card");
    setTarget(null);
    if (dragEl || !hasFiles(e)) return;

    const paths = [...e.dataTransfer.files].map((f) => window.api.pathFor(f)).filter(Boolean);
    const images = paths.filter((p) => IMAGE_EXT.test(p));
    const rest = paths.filter((p) => !IMAGE_EXT.test(p)); // áudios e pastas

    if (images.length) {
      if (card) {
        const copied = await window.api.coverFromPath(images[0]);
        if (copied) await applyCover(find(card.dataset.id), copied);
      } else {
        toast("solte a imagem em cima de um item");
      }
    }
    if (rest.length) {
      const added = await window.api.addFiles(rest);
      if (added.length) await addNew(added);
      else if (!images.length) toast("nenhum áudio encontrado");
    }
  });

  /* ---------- player ---------- */
  const srcOf = (it) => (isStream(it) ? it.url : fileUrl(it.file));

  function setStatus(text, err = false) {
    const el = $("p-status");
    el.textContent = text;
    el.classList.toggle("err", err);
  }

  function applySpeed() {
    const rate = isStream(find(currentId)) ? 1 : state.speed;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    $("p-speed").textContent = state.speed + "x";
    $("p-speed").classList.toggle("on", state.speed !== 1);
  }

  function playItem(id, fromHistory = false) {
    const it = find(id);
    if (!it) return;
    currentId = id;
    pendingSeek = null;
    if (!fromHistory && history[history.length - 1] !== id) {
      history.push(id);
      if (history.length > 50) history.shift();
    }
    state.lastId = id;
    state.lastTime = 0;
    saveState();
    audio.src = srcOf(it);
    applySpeed();
    $("player").classList.toggle("live", isStream(it));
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
      const first = visibleItems()[0] || items[0];
      if (first) playItem(first.id);
      return;
    }
    const it = find(currentId);
    if (!audio.paused) return audio.pause();
    if (isStream(it)) audio.src = srcOf(it); // volta ao vivo, sem buffer antigo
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
  }

  function nextId(dir) {
    if (!items.length) return null;
    if (state.shuffle && dir > 0 && items.length > 1) {
      let id;
      do { id = items[Math.floor(Math.random() * items.length)].id; } while (id === currentId);
      return id;
    }
    const i = items.findIndex((x) => x.id === currentId);
    return items[(i + dir + items.length) % items.length].id;
  }

  function step(dir) {
    if (dir < 0 && state.shuffle && history.length > 1) {
      history.pop();
      return playItem(history[history.length - 1], true);
    }
    const id = nextId(dir);
    if (id) playItem(id);
  }

  function updatePlayer() {
    const it = find(currentId);
    if (!it) return;
    $("player").hidden = false;
    $("p-name").textContent = it.name;
    const c = $("p-cover");
    c.innerHTML = "";
    if (it.cover) {
      const img = document.createElement("img");
      img.src = fileUrl(it.cover);
      img.alt = "";
      c.appendChild(img);
    } else {
      c.textContent = it.name.trim().slice(0, 2).toLowerCase();
    }
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: it.name,
        artist: "radddio",
        artwork: it.cover ? [{ src: fileUrl(it.cover) }] : [],
      });
    }
  }

  function rememberPosition() {
    if (!currentId || pendingSeek !== null || isStream(find(currentId))) return;
    if (!isFinite(audio.duration)) return;
    state.lastTime = audio.currentTime;
    saveState();
  }

  audio.addEventListener("playing", () => {
    setStatus(isStream(find(currentId)) ? "ao vivo" : "tocando");
    $("p-toggle").textContent = "pause";
    render();
  });
  audio.addEventListener("pause", () => {
    if (currentId && !audio.ended) setStatus("pausado");
    $("p-toggle").textContent = "play";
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
    const i = items.findIndex((x) => x.id === currentId);
    if (state.repeat === "off" && !state.shuffle && i === items.length - 1) {
      setStatus("fim da lista");
      return;
    }
    step(1);
  });

  const seek = $("p-seek");
  let seeking = false;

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
    if (!seeking && Date.now() - lastSave > 5000) {
      lastSave = Date.now();
      rememberPosition();
    }
  });
  audio.addEventListener("loadedmetadata", () => {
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
  window.addEventListener("beforeunload", rememberPosition);

  $("p-toggle").addEventListener("click", toggle);
  $("p-prev").addEventListener("click", () => step(-1));
  $("p-next").addEventListener("click", () => step(1));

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
    navigator.mediaSession.setActionHandler("play", toggle);
    navigator.mediaSession.setActionHandler("pause", toggle);
    navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
  }

  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, dialog, [contenteditable='true']")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === "BUTTON" && e.key === " ") return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowUp") { e.preventDefault(); setVol(+vol.value + 0.05); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setVol(+vol.value - 0.05); }
    else if (e.key === "/") { e.preventDefault(); search.focus(); search.select(); }
    else if (e.key === "s") toggleShuffle();
    else if (e.key === "r") cycleRepeat();
    else if (e.key === "f" && currentId) toggleFav(currentId);
  });

  /* ---------- início ---------- */
  (async () => {
    items = await window.api.load();
    paintModes();
    applySpeed();

    // retoma de onde parou (sem tocar sozinho)
    const last = state.lastId && find(state.lastId);
    if (last) {
      currentId = last.id;
      history = [last.id];
      $("player").classList.toggle("live", isStream(last));
      if (!isStream(last)) {
        pendingSeek = state.lastTime || 0;
        audio.src = srcOf(last);
      }
      applySpeed();
      setStatus("pausado");
      $("p-toggle").textContent = "play";
      updatePlayer();
    }
    render();
  })();
})();

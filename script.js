(() => {
  const VOL_KEY = "radddio-vol";
  const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

  const $ = (id) => document.getElementById(id);
  const grid = $("grid");
  const audio = new Audio();
  audio.preload = "metadata";

  let items = [];
  let currentId = null;

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fileUrl = (p) => "file://" + p.split("/").map(encodeURIComponent).join("/");
  const find = (id) => items.find((x) => x.id === id);
  const persist = () => window.api.save(items);
  const isStream = (it) => it && it.kind === "stream";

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
    $("empty").hidden = items.length > 0;
    $("count").textContent = items.length ? `${items.length} ${items.length === 1 ? "item" : "itens"}` : "";

    items.forEach((it) => {
      const active = it.id === currentId;
      const card = document.createElement("div");
      card.className = "card" + (active ? " active" : "");
      card.draggable = true;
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
      const cov = document.createElement("button");
      cov.textContent = "capa";
      cov.addEventListener("click", (e) => { e.stopPropagation(); chooseCover(it.id); });
      const del = document.createElement("button");
      del.className = "del";
      del.textContent = "remover";
      del.addEventListener("click", (e) => { e.stopPropagation(); remove(it.id); });
      actions.append(cov, del);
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
      kind.textContent = mark + (isStream(it) ? "stream ao vivo" : "arquivo");
      caption.append(name, kind);

      card.append(cover, caption);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target === card) active ? toggle() : playItem(it.id);
      });
      grid.appendChild(card);
    });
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
    await persist();
    render();
  }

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

  function playItem(id) {
    const it = find(id);
    if (!it) return;
    currentId = id;
    audio.src = srcOf(it);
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
      if (items[0]) playItem(items[0].id);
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
    $("player").hidden = true;
  }

  function step(dir) {
    if (!items.length) return;
    const i = items.findIndex((x) => x.id === currentId);
    const n = (i + dir + items.length) % items.length;
    playItem(items[n].id);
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

  audio.addEventListener("playing", () => {
    setStatus(isStream(find(currentId)) ? "ao vivo" : "tocando");
    $("p-toggle").textContent = "pause";
    render();
  });
  audio.addEventListener("pause", () => {
    if (currentId && !audio.ended) setStatus("pausado");
    $("p-toggle").textContent = "play";
    render();
  });
  audio.addEventListener("waiting", () => setStatus("buffering..."));
  audio.addEventListener("error", () => currentId && setStatus("arquivo ou stream indisponível", true));
  audio.addEventListener("ended", () => step(1));

  const seek = $("p-seek");
  let seeking = false;

  function paintTime(cur) {
    $("p-time").textContent = `${fmt(cur)} / ${fmt(audio.duration)}`;
  }

  audio.addEventListener("timeupdate", () => {
    if (seeking || !isFinite(audio.duration) || !audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    seek.value = pct * 10;
    setFill(seek, pct);
    paintTime(audio.currentTime);
  });
  audio.addEventListener("loadedmetadata", () => paintTime(0));
  seek.addEventListener("input", () => {
    seeking = true;
    setFill(seek, seek.value / 10);
    if (isFinite(audio.duration)) paintTime((seek.value / 1000) * audio.duration);
  });
  seek.addEventListener("change", () => {
    if (isFinite(audio.duration)) audio.currentTime = (seek.value / 1000) * audio.duration;
    seeking = false;
  });

  $("p-toggle").addEventListener("click", toggle);
  $("p-prev").addEventListener("click", () => step(-1));
  $("p-next").addEventListener("click", () => step(1));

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
    if (e.target.tagName === "BUTTON" && e.key === " ") return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowUp") { e.preventDefault(); setVol(+vol.value + 0.05); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setVol(+vol.value - 0.05); }
  });

  /* ---------- início ---------- */
  (async () => {
    items = await window.api.load();
    render();
  })();
})();

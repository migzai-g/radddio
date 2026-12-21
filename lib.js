"use strict";
// Biblioteca em disco do radddio (sem Electron, para poder ser testada com node puro).
//
// Modelo de itens em library.json:
//   { kind: "file",     id, name, artist, file, cover, ... }              faixa solta
//   { kind: "stream",   id, name, url, cover, ... }                       rádio ao vivo
//   { kind: "album",    id, name, artist, year, cover, tracks: [...] }    pasta importada
//   { kind: "playlist", id, name, cover, refs: [idDeFaixa, ...] }         lista do usuário
// Faixa de álbum: { id, name, artist, file, dur, no }

const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { readTags } = require("./tags");

const AUDIO = new Set([".mp3", ".flac", ".wav", ".ogg", ".opus", ".m4a", ".aac", ".webm", ".wma"]);
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"]);
// nomes de imagem que normalmente são a capa de uma pasta, do mais ao menos provável
const COVER_NAMES = ["cover", "folder", "front", "albumart", "album", "artwork", "capa"];
const VARIOUS = "vários artistas";

const ext = (p) => path.extname(p).toLowerCase();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const NUM_PREFIX = /^\s*(\d{1,3})\s*(?:[-._)]\s*|\s+)(.+)$/;

function mode(values) {
  const count = new Map();
  for (const v of values) if (v) count.set(v, (count.get(v) || 0) + 1);
  let best = "";
  let n = 0;
  for (const [v, c] of count) if (c > n) { best = v; n = c; }
  return best;
}

function createLib(DATA, hooks = {}) {
  const TRACKS = path.join(DATA, "tracks");
  const COVERS = path.join(DATA, "covers");
  const DB = path.join(DATA, "library.json");
  const progress = hooks.progress || (() => {});

  fs.mkdirSync(TRACKS, { recursive: true });
  fs.mkdirSync(COVERS, { recursive: true });

  const inData = (p) => typeof p === "string" && path.resolve(p).startsWith(DATA + path.sep);

  /* ---------- arquivos ---------- */
  async function copyIn(src, dir, nameHint) {
    const dest = path.join(dir, `${uid()}-${nameHint || path.basename(src)}`);
    await fsp.copyFile(src, dest);
    return dest;
  }

  async function saveEmbedded(pic) {
    const dest = path.join(COVERS, `${uid()}-embedded.${pic.ext}`);
    await fsp.writeFile(dest, pic.data);
    return dest;
  }

  async function coverFromPath(p) {
    if (!p || !IMAGE.has(ext(p))) return null;
    return copyIn(p, COVERS);
  }

  async function deleteAsset(p) {
    if (!inData(p)) return;
    try { await fsp.unlink(p); } catch {}
  }

  // procura a imagem de capa dentro de uma pasta
  async function folderImage(dir) {
    let names;
    try { names = await fsp.readdir(dir); } catch { return null; }
    const imgs = names.filter((n) => !n.startsWith(".") && IMAGE.has(ext(n)));
    if (!imgs.length) return null;
    const base = (n) => path.basename(n, ext(n)).toLowerCase();
    for (const want of COVER_NAMES) {
      const hit = imgs.find((n) => base(n) === want) || imgs.find((n) => base(n).startsWith(want));
      if (hit) return path.join(dir, hit);
    }
    return imgs.length === 1 ? path.join(dir, imgs[0]) : null; // com várias fotos aleatórias, melhor não chutar
  }

  // lista os áudios de uma pasta (recursivo, ordem natural), sem entrar em loops de symlink
  async function walk(p, files, seen) {
    let st;
    try { st = await fsp.stat(p); } catch { return; }
    if (st.isDirectory()) {
      let real = p;
      try { real = await fsp.realpath(p); } catch {}
      if (seen.has(real)) return;
      seen.add(real);
      let names;
      try { names = await fsp.readdir(p); } catch { return; }
      names = names.filter((n) => !n.startsWith(".")).sort(collator.compare);
      for (const n of names) await walk(path.join(p, n), files, seen);
    } else if (AUDIO.has(ext(p))) {
      files.push(p);
    }
  }

  /* ---------- montagem de álbuns ---------- */
  const baseName = (f) => path.basename(f, ext(f));

  function sortEntries(entries) {
    return entries.sort((a, b) => {
      const da = a.tags.disc || a.grp + 1;
      const db = b.tags.disc || b.grp + 1;
      if (da !== db) return da - db;
      const ta = a.tags.track || numberOf(a.src) || 9999;
      const tb = b.tags.track || numberOf(b.src) || 9999;
      if (ta !== tb) return ta - tb;
      return collator.compare(baseName(a.src), baseName(b.src));
    });
  }

  function numberOf(f) {
    const m = NUM_PREFIX.exec(baseName(f));
    return m ? parseInt(m[1], 10) : 0;
  }

  async function copyTracks(entries, albumArtist, numbered) {
    const tracks = [];
    for (const e of entries) {
      const dest = await copyIn(e.src, TRACKS);
      let name = e.tags.title;
      if (!name) {
        name = baseName(e.src);
        if (numbered) {
          const m = NUM_PREFIX.exec(name);
          if (m) name = m[2].trim();
        }
      }
      const t = { id: uid(), name, artist: "", file: dest, dur: 0, no: tracks.length + 1 };
      if (e.tags.artist && e.tags.artist !== albumArtist) t.artist = e.tags.artist;
      tracks.push(t);
      done++;
      progress({ done, total, label: name });
    }
    return tracks;
  }

  async function embeddedCover(entries) {
    // relê só as primeiras faixas com a capa embutida; o resto só leu texto
    for (const e of entries.slice(0, 12)) {
      const pic = readTags(e.src).picture;
      if (pic) return saveEmbedded(pic);
    }
    return "";
  }

  async function buildAlbum(entries, folderName, dirs) {
    sortEntries(entries);
    const albumTag = mode(entries.map((e) => e.tags.album));
    const artists = [...new Set(entries.map((e) => e.tags.artist).filter(Boolean))];
    let artist = mode(entries.map((e) => e.tags.albumArtist));
    if (!artist) artist = artists.length === 1 ? artists[0] : artists.length > 1 ? VARIOUS : "";
    const numbered = entries.length > 1 && entries.every((e) => NUM_PREFIX.test(baseName(e.src)));

    let cover = "";
    for (const d of dirs) {
      const img = d && (await folderImage(d));
      if (img) { cover = await coverFromPath(img); break; }
    }
    if (!cover) cover = await embeddedCover(entries);

    return {
      id: uid(),
      kind: "album",
      name: albumTag || folderName || "álbum",
      artist,
      year: mode(entries.map((e) => e.tags.year)),
      cover,
      tracks: await copyTracks(entries, artist, numbered),
      added: Date.now(),
    };
  }

  async function buildSingle(src, tags) {
    let cover = "";
    if (tags.picture) cover = await saveEmbedded(tags.picture);
    else {
      const full = readTags(src);
      if (full.picture) cover = await saveEmbedded(full.picture);
    }
    const dest = await copyIn(src, TRACKS);
    const name = tags.title || baseName(src);
    done++;
    progress({ done, total, label: name });
    return { id: uid(), kind: "file", name, artist: tags.artist || "", file: dest, cover, added: Date.now() };
  }

  /* ---------- importação ---------- */
  let done = 0;
  let total = 0;

  // Pasta com 2+ áudios vira álbum (uma pasta por álbum; CD1/CD2 com a mesma tag de álbum se juntam).
  // Arquivos soltos viram faixas, a menos que 2+ tenham a mesma tag de álbum.
  async function importPaths(paths) {
    const seen = new Set();
    const dirGroups = [];
    const loose = [];

    for (const p of paths) {
      let st;
      try { st = await fsp.stat(p); } catch { continue; }
      if (st.isDirectory()) {
        const files = [];
        await walk(p, files, seen);
        const byDir = new Map();
        for (const f of files) {
          const d = path.dirname(f);
          if (!byDir.has(d)) byDir.set(d, []);
          byDir.get(d).push(f);
        }
        for (const [dir, fl] of byDir) dirGroups.push({ dir, files: fl });
      } else if (AUDIO.has(ext(p))) {
        loose.push(p);
      }
    }

    done = 0;
    total = loose.length + dirGroups.reduce((n, g) => n + g.files.length, 0);
    if (!total) return [];
    progress({ done, total, label: "lendo tags" });

    const readEntries = (files, grp) => files.map((src) => ({ src, grp, tags: readTags(src, { picture: false }) }));

    // junta pastas irmãs que tenham o mesmo álbum nas tags (multi-disco)
    const merged = new Map();
    const list = [];
    for (const g of dirGroups) {
      const entries = readEntries(g.files, 0);
      const albumTag = mode(entries.map((e) => e.tags.album));
      const key = albumTag ? path.dirname(g.dir) + "\0" + albumTag : null;
      if (key && merged.has(key)) {
        const m = merged.get(key);
        entries.forEach((e) => (e.grp = m.dirs.length));
        m.entries.push(...entries);
        m.dirs.push(g.dir);
      } else {
        const m = { entries, dirs: [g.dir], name: path.basename(g.dir) };
        if (key) merged.set(key, m);
        list.push(m);
      }
    }

    const out = [];
    for (const m of list) {
      if (m.entries.length >= 2) out.push(await buildAlbum(m.entries, m.name, m.dirs));
      else out.push(await buildSingle(m.entries[0].src, m.entries[0].tags));
    }

    // arquivos soltos
    const looseEntries = readEntries(loose, 0);
    const byAlbum = new Map();
    const singles = [];
    for (const e of looseEntries) {
      if (!e.tags.album) { singles.push(e); continue; }
      if (!byAlbum.has(e.tags.album)) byAlbum.set(e.tags.album, []);
      byAlbum.get(e.tags.album).push(e);
    }
    for (const [, es] of byAlbum) {
      if (es.length >= 2) out.push(await buildAlbum(es, "", [path.dirname(es[0].src)]));
      else singles.push(...es);
    }
    for (const e of singles) out.push(await buildSingle(e.src, e.tags));

    return out;
  }

  // só as faixas, para acrescentar a um álbum que já existe
  async function importTracks(paths) {
    const seen = new Set();
    const files = [];
    for (const p of paths) await walk(p, files, seen);
    done = 0;
    total = files.length;
    if (!total) return [];
    const entries = files.map((src) => ({ src, grp: 0, tags: readTags(src, { picture: false }) }));
    sortEntries(entries);
    const numbered = entries.length > 1 && entries.every((e) => NUM_PREFIX.test(baseName(e.src)));
    return copyTracks(entries, "", numbered);
  }

  /* ---------- library.json ---------- */
  function normalizeItem(it) {
    it.cover = typeof it.cover === "string" ? it.cover : "";
    if (it.kind === "album") it.tracks = Array.isArray(it.tracks) ? it.tracks.filter((t) => t && t.id && t.file) : [];
    if (it.kind === "playlist") it.refs = Array.isArray(it.refs) ? it.refs : [];
    if (!it.added) it.added = 0;
    return it;
  }

  async function load() {
    try {
      const raw = JSON.parse(await fsp.readFile(DB, "utf8"));
      const list = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : [];
      // cópia de segurança única da biblioteca antiga, caso a nova versão não agrade
      const bak = DB + ".bak";
      if (!fs.existsSync(bak)) { try { await fsp.copyFile(DB, bak); } catch {} }
      return list.filter((x) => x && typeof x === "object" && x.id && x.kind).map(normalizeItem);
    } catch {
      return [];
    }
  }

  async function save(items) {
    const tmp = DB + ".tmp";
    await fsp.writeFile(tmp, JSON.stringify(items, null, 2));
    await fsp.rename(tmp, DB);
  }

  return { DATA, AUDIO, IMAGE, inData, load, save, importPaths, importTracks, coverFromPath, deleteAsset };
}

module.exports = { createLib, AUDIO, IMAGE };

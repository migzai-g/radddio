"use strict";
// Leitor mínimo de tags de áudio, sem dependências.
// Suporta: ID3v2.2/2.3/2.4 + ID3v1 (mp3), FLAC, Ogg Vorbis/Opus e MP4/M4A.
// Devolve sempre o mesmo formato, mesmo quando o arquivo não tem tag alguma.

const fs = require("fs");

const MAX_BLOCK = 48 * 1024 * 1024;

/* ---------- utilidades ---------- */
function swap16(buf) {
  const n = buf.length & ~1;
  return Buffer.from(buf.subarray(0, n)).swap16();
}

function decodeText(buf, enc) {
  if (!buf || !buf.length) return "";
  let s;
  if (enc === 1) {
    if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) s = swap16(buf.subarray(2)).toString("utf16le");
    else if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) s = buf.subarray(2).toString("utf16le");
    else s = buf.toString("utf16le");
  } else if (enc === 2) {
    s = swap16(buf).toString("utf16le");
  } else if (enc === 3) {
    s = buf.toString("utf8");
  } else {
    s = buf.toString("latin1");
  }
  // vários valores vêm separados por \0
  return s
    .replace(/\uFEFF/g, "")
    .split("\0")
    .map((x) => x.trim())
    .filter(Boolean)
    .join(" / ");
}

function sniffImage(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b.toString("latin1", 0, 3) === "GIF") return "gif";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (b.toString("latin1", 0, 2) === "BM") return "bmp";
  return null;
}

function mkPic(buf) {
  const ext = sniffImage(buf);
  return ext ? { ext, data: Buffer.from(buf) } : null;
}

const num = (s) => {
  const n = parseInt(String(s || "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const year = (s) => {
  const m = /\d{4}/.exec(String(s || ""));
  return m ? m[0] : "";
};

/* ---------- ID3 ---------- */
const synchsafe = (b, o) =>
  ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);

function unsync(b) {
  const out = Buffer.alloc(b.length);
  let j = 0;
  for (let i = 0; i < b.length; i++) {
    out[j++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return out.subarray(0, j);
}

function findTerm(buf, start, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = start; i + 1 < buf.length; i += 2) if (buf[i] === 0 && buf[i + 1] === 0) return i;
    return -1;
  }
  return buf.indexOf(0, start);
}

function parseAPIC(fr, v22) {
  if (fr.length < 6) return null;
  const enc = fr[0];
  let p = 1;
  if (v22) {
    p += 3; // formato de 3 letras (JPG/PNG)
  } else {
    const z = fr.indexOf(0, p);
    if (z < 0) return null;
    p = z + 1; // mime
  }
  const type = fr[p++];
  const z = findTerm(fr, p, enc);
  if (z < 0) return null;
  p = z + (enc === 1 || enc === 2 ? 2 : 1);
  const pic = mkPic(fr.subarray(p));
  return pic ? { type, pic } : null;
}

const ID3_V22 = { TT2: "TIT2", TP1: "TPE1", TAL: "TALB", TP2: "TPE2", TRK: "TRCK", TPA: "TPOS", TYE: "TYER", PIC: "APIC" };

function parseID3(fd, size, wantPic) {
  const head = Buffer.alloc(10);
  if (fs.readSync(fd, head, 0, 10, 0) < 10 || head.toString("latin1", 0, 3) !== "ID3") return null;
  const ver = head[3];
  const flags = head[5];
  if (ver < 2 || ver > 4) return null;
  const tagSize = synchsafe(head, 6);
  const len = Math.min(tagSize, size - 10, MAX_BLOCK);
  if (len <= 0) return null;
  let data = Buffer.alloc(len);
  fs.readSync(fd, data, 0, len, 10);
  if (flags & 0x80 && ver < 4) data = unsync(data);

  let pos = 0;
  if (flags & 0x40 && data.length >= 4) {
    if (ver === 3) pos = 4 + data.readUInt32BE(0);
    else if (ver === 4) pos = synchsafe(data, 0);
  }

  const out = {};
  let picType = -1;
  const idLen = ver === 2 ? 3 : 4;
  const hLen = ver === 2 ? 6 : 10;

  while (pos + hLen <= data.length) {
    const rawId = data.toString("latin1", pos, pos + idLen);
    if (!/^[A-Z0-9]+$/.test(rawId)) break; // chegou no padding
    let fsz;
    let fflags = 0;
    if (ver === 2) fsz = (data[pos + 3] << 16) | (data[pos + 4] << 8) | data[pos + 5];
    else if (ver === 3) fsz = data.readUInt32BE(pos + 4);
    else fsz = synchsafe(data, pos + 4);
    if (ver > 2) fflags = data.readUInt16BE(pos + 8);
    pos += hLen;
    if (fsz <= 0 || pos + fsz > data.length) break;
    let fr = data.subarray(pos, pos + fsz);
    pos += fsz;

    if (ver === 3 && fflags & 0xc000) continue; // comprimido ou criptografado
    if (ver === 4) {
      if (fflags & 0x000c) continue; // comprimido ou criptografado
      if (fflags & 0x0001) fr = fr.subarray(4); // data length indicator
      if (fflags & 0x0002) fr = unsync(fr);
    }
    if (!fr.length) continue;

    const id = ver === 2 ? ID3_V22[rawId] || rawId : rawId;
    if (id === "APIC") {
      if (!wantPic) continue;
      const a = parseAPIC(fr, ver === 2);
      if (a && (!out.picture || (a.type === 3 && picType !== 3))) {
        out.picture = a.pic;
        picType = a.type;
      }
    } else if (id[0] === "T" && id !== "TXXX") {
      const txt = decodeText(fr.subarray(1), fr[0]);
      if (id === "TIT2") out.title = txt;
      else if (id === "TPE1") out.artist = txt;
      else if (id === "TALB") out.album = txt;
      else if (id === "TPE2") out.albumArtist = txt;
      else if (id === "TRCK") out.track = num(txt);
      else if (id === "TPOS") out.disc = num(txt);
      else if (id === "TDRC" || id === "TYER") out.year = out.year || year(txt);
    }
  }
  return out;
}

function parseID3v1(fd, size) {
  if (size < 128) return null;
  const b = Buffer.alloc(128);
  fs.readSync(fd, b, 0, 128, size - 128);
  if (b.toString("latin1", 0, 3) !== "TAG") return null;
  const f = (a, z) => b.toString("latin1", a, z).replace(/[\0\s]+$/g, "").trim();
  const out = { title: f(3, 33), artist: f(33, 63), album: f(63, 93), year: year(f(93, 97)) };
  if (b[125] === 0 && b[126] !== 0) out.track = b[126];
  return out;
}

/* ---------- Vorbis comments / FLAC / Ogg ---------- */
function parseFlacPicture(b) {
  try {
    let p = 0;
    const type = b.readUInt32BE(p); p += 4;
    const ml = b.readUInt32BE(p); p += 4 + ml;
    const dl = b.readUInt32BE(p); p += 4 + dl;
    p += 16; // largura, altura, profundidade, cores
    const n = b.readUInt32BE(p); p += 4;
    const pic = mkPic(b.subarray(p, p + n));
    return pic ? { type, pic } : null;
  } catch {
    return null;
  }
}

function parseVorbisComments(buf, off, out, wantPic) {
  let p = off;
  p += 4 + buf.readUInt32LE(p); // vendor
  const n = buf.readUInt32LE(p);
  p += 4;
  let picType = -1;
  for (let i = 0; i < n && p + 4 <= buf.length; i++) {
    const l = buf.readUInt32LE(p);
    p += 4;
    if (p + l > buf.length) break;
    const s = buf.toString("utf8", p, p + l);
    p += l;
    const eq = s.indexOf("=");
    if (eq < 1) continue;
    const k = s.slice(0, eq).toUpperCase();
    const v = s.slice(eq + 1).trim();
    if (!v) continue;
    if (k === "TITLE") out.title = out.title || v;
    else if (k === "ARTIST") out.artist = out.artist ? `${out.artist}, ${v}` : v;
    else if (k === "ALBUM") out.album = out.album || v;
    else if (k === "ALBUMARTIST" || k === "ALBUM ARTIST") out.albumArtist = out.albumArtist || v;
    else if (k === "TRACKNUMBER") out.track = out.track || num(v);
    else if (k === "DISCNUMBER") out.disc = out.disc || num(v);
    else if (k === "DATE" || k === "YEAR") out.year = out.year || year(v);
    else if (k === "METADATA_BLOCK_PICTURE" && wantPic) {
      const a = parseFlacPicture(Buffer.from(v, "base64"));
      if (a && (!out.picture || (a.type === 3 && picType !== 3))) {
        out.picture = a.pic;
        picType = a.type;
      }
    }
  }
}

function parseFlac(fd, size, wantPic) {
  const out = {};
  let pos = 4;
  let picType = -1;
  const hdr = Buffer.alloc(4);
  while (pos + 4 <= size) {
    fs.readSync(fd, hdr, 0, 4, pos);
    const last = hdr[0] & 0x80;
    const type = hdr[0] & 0x7f;
    const len = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3];
    pos += 4;
    if (pos + len > size) break;
    if (type === 4 || (type === 6 && wantPic)) {
      if (len <= MAX_BLOCK) {
        const b = Buffer.alloc(len);
        fs.readSync(fd, b, 0, len, pos);
        if (type === 4) {
          try { parseVorbisComments(b, 0, out, false); } catch {}
        } else {
          const a = parseFlacPicture(b);
          if (a && (!out.picture || (a.type === 3 && picType !== 3))) {
            out.picture = a.pic;
            picType = a.type;
          }
        }
      }
    }
    pos += len;
    if (last) break;
  }
  return out;
}

function parseOgg(fd, size, wantPic) {
  const cap = Math.min(size, 8 * 1024 * 1024);
  const buf = Buffer.alloc(cap);
  fs.readSync(fd, buf, 0, cap, 0);
  let pos = 0;
  let idx = 0;
  let chunks = [];
  while (pos + 27 <= cap && buf.toString("latin1", pos, pos + 4) === "OggS") {
    const nseg = buf[pos + 26];
    let body = pos + 27 + nseg;
    for (let i = 0; i < nseg; i++) {
      const l = buf[pos + 27 + i];
      chunks.push(buf.subarray(body, body + l));
      body += l;
      if (l < 255) {
        const pkt = Buffer.concat(chunks);
        chunks = [];
        if (idx === 1) {
          const out = {};
          let off = -1;
          if (pkt.toString("latin1", 0, 8) === "OpusTags") off = 8;
          else if (pkt[0] === 3 && pkt.toString("latin1", 1, 7) === "vorbis") off = 7;
          if (off < 0) return null;
          try { parseVorbisComments(pkt, off, out, wantPic); } catch {}
          return out;
        }
        idx++;
      }
    }
    pos = body;
  }
  return null;
}

/* ---------- MP4 / M4A ---------- */
function* boxes(buf, start, end) {
  let p = start;
  while (p + 8 <= end) {
    let len = buf.readUInt32BE(p);
    const type = buf.toString("latin1", p + 4, p + 8);
    let hdr = 8;
    if (len === 1) {
      if (p + 16 > end) return;
      len = Number(buf.readBigUInt64BE(p + 8));
      hdr = 16;
    } else if (len === 0) {
      len = end - p;
    }
    if (len < hdr || p + len > end) return;
    yield { type, body: p + hdr, end: p + len };
    p += len;
  }
}

function findBox(buf, start, end, path) {
  const [first, ...rest] = path;
  for (const b of boxes(buf, start, end)) {
    if (b.type !== first) continue;
    if (!rest.length) return b;
    const inner = b.type === "meta" ? b.body + 4 : b.body;
    const r = findBox(buf, inner, b.end, rest);
    if (r) return r;
  }
  return null;
}

function parseMp4(fd, size, wantPic) {
  const h = Buffer.alloc(16);
  let pos = 0;
  while (pos + 8 <= size) {
    const got = fs.readSync(fd, h, 0, 16, pos);
    if (got < 8) return null;
    let len = h.readUInt32BE(0);
    const type = h.toString("latin1", 4, 8);
    let hdr = 8;
    if (len === 1) {
      if (got < 16) return null;
      len = Number(h.readBigUInt64BE(8));
      hdr = 16;
    } else if (len === 0) {
      len = size - pos;
    }
    if (len < hdr) return null;
    if (type === "moov") {
      const n = len - hdr;
      if (n <= 0 || n > MAX_BLOCK) return null;
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, pos + hdr);
      let ilst = findBox(buf, 0, n, ["udta", "meta", "ilst"]) || findBox(buf, 0, n, ["meta", "ilst"]);
      if (!ilst) return {};
      const out = {};
      for (const it of boxes(buf, ilst.body, ilst.end)) {
        const d = [...boxes(buf, it.body, it.end)].find((x) => x.type === "data");
        if (!d || d.end - d.body < 8) continue;
        const payload = buf.subarray(d.body + 8, d.end);
        const text = () => payload.toString("utf8").trim();
        switch (it.type) {
          case "\u00a9nam": out.title = text(); break;
          case "\u00a9ART": out.artist = text(); break;
          case "\u00a9alb": out.album = text(); break;
          case "aART": out.albumArtist = text(); break;
          case "\u00a9day": out.year = year(text()); break;
          case "trkn": if (payload.length >= 4) out.track = payload.readUInt16BE(2); break;
          case "disk": if (payload.length >= 4) out.disc = payload.readUInt16BE(2); break;
          case "covr": if (wantPic) { const pic = mkPic(payload); if (pic && !out.picture) out.picture = pic; } break;
          default: break;
        }
      }
      return out;
    }
    pos += len;
  }
  return null;
}

/* ---------- API ---------- */
function normalize(t) {
  t = t || {};
  return {
    title: t.title || "",
    artist: t.artist || "",
    album: t.album || "",
    albumArtist: t.albumArtist || "",
    track: t.track || 0,
    disc: t.disc || 0,
    year: t.year || "",
    picture: t.picture || null,
  };
}

// opts.picture = false pula a capa embutida (mais rápido quando só interessa o texto)
function readTags(file, opts = {}) {
  const wantPic = opts.picture !== false;
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const m = Buffer.alloc(12);
    fs.readSync(fd, m, 0, 12, 0);
    let t = null;
    if (m.toString("latin1", 0, 3) === "ID3") t = parseID3(fd, size, wantPic);
    else if (m.toString("latin1", 0, 4) === "fLaC") t = parseFlac(fd, size, wantPic);
    else if (m.toString("latin1", 0, 4) === "OggS") t = parseOgg(fd, size, wantPic);
    else if (m.toString("latin1", 4, 8) === "ftyp") t = parseMp4(fd, size, wantPic);
    if (!t) t = parseID3v1(fd, size);
    return normalize(t);
  } catch {
    return normalize(null);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

module.exports = { readTags, sniffImage };

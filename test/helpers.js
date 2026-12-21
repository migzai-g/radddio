"use strict";
// Gera arquivos de áudio "de mentira" só com as tags, para testar sem ffmpeg nem áudio real.

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4", "hex");

const synchsafe = (n) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

// texto em UTF-16 com BOM (encoding 1), o jeito que muito software grava
const utf16 = (s) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, "utf16le")]);
const latin1 = (s) => Buffer.concat([Buffer.from([0]), Buffer.from(s, "latin1")]);

function id3Frame(ver, id, body) {
  const size = ver === 4 ? synchsafe(body.length) : be32(body.length);
  return Buffer.concat([Buffer.from(id, "latin1"), size, Buffer.alloc(2), body]);
}

// tags: { title, artist, album, albumArtist, track, disc, year, picture, utf16 }
function id3(tags, ver = 3) {
  const text = (s) => (tags.utf16 ? utf16(s) : latin1(s));
  const frames = [];
  if (tags.title) frames.push(id3Frame(ver, "TIT2", text(tags.title)));
  if (tags.artist) frames.push(id3Frame(ver, "TPE1", text(tags.artist)));
  if (tags.album) frames.push(id3Frame(ver, "TALB", text(tags.album)));
  if (tags.albumArtist) frames.push(id3Frame(ver, "TPE2", text(tags.albumArtist)));
  if (tags.track) frames.push(id3Frame(ver, "TRCK", text(String(tags.track) + "/12")));
  if (tags.disc) frames.push(id3Frame(ver, "TPOS", text(String(tags.disc))));
  if (tags.year) frames.push(id3Frame(ver, ver === 4 ? "TDRC" : "TYER", text(String(tags.year))));
  if (tags.picture) {
    const body = Buffer.concat([Buffer.from([0]), Buffer.from("image/png\0", "latin1"), Buffer.from([3]), Buffer.from("\0"), tags.picture]);
    frames.push(id3Frame(ver, "APIC", body));
  }
  const body = Buffer.concat(frames);
  const padding = Buffer.alloc(16);
  const head = Buffer.concat([Buffer.from("ID3"), Buffer.from([ver, 0, 0]), synchsafe(body.length + padding.length)]);
  // algumas "batidas" de mp3 depois da tag, para parecer um arquivo de verdade
  return Buffer.concat([head, body, padding, Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(64)]);
}

function vorbisComments(tags) {
  const vendor = Buffer.from("radddio-test");
  const entries = Object.entries(tags).map(([k, v]) => Buffer.from(`${k}=${v}`, "utf8"));
  return Buffer.concat([le32(vendor.length), vendor, le32(entries.length), ...entries.flatMap((e) => [le32(e.length), e])]);
}

function flac(tags, picture) {
  const block = (type, data, last) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff]), data]);
  const blocks = [block(0, Buffer.alloc(34), false), block(4, vorbisComments(tags), !picture)];
  if (picture) {
    const mime = Buffer.from("image/png");
    const pic = Buffer.concat([be32(3), be32(mime.length), mime, be32(0), Buffer.alloc(16), be32(picture.length), picture]);
    blocks.push(block(6, pic, true));
  }
  return Buffer.concat([Buffer.from("fLaC"), ...blocks, Buffer.alloc(32)]);
}

function oggOpus(tags) {
  const page = (seq, packets) => {
    const lace = [];
    const bodies = [];
    for (const p of packets) {
      let n = p.length;
      while (n >= 255) { lace.push(255); n -= 255; }
      lace.push(n);
      bodies.push(p);
    }
    const head = Buffer.alloc(27);
    head.write("OggS", 0, "latin1");
    head.writeUInt32LE(seq, 18);
    head[26] = lace.length;
    return Buffer.concat([head, Buffer.from(lace), ...bodies]);
  };
  const idHeader = Buffer.concat([Buffer.from("OpusHead"), Buffer.alloc(11)]);
  const comment = Buffer.concat([Buffer.from("OpusTags"), vorbisComments(tags)]);
  return Buffer.concat([page(0, [idHeader]), page(1, [comment]), Buffer.alloc(32)]);
}

function mp4(tags, picture) {
  const box = (type, ...kids) => {
    const body = Buffer.concat(kids);
    return Buffer.concat([be32(body.length + 8), Buffer.from(type, "latin1"), body]);
  };
  const data = (flags, payload) => box("data", be32(flags), Buffer.alloc(4), payload);
  const item = (type, flags, payload) => box(type, data(flags, payload));
  const items = [];
  if (tags.title) items.push(item("\u00a9nam", 1, Buffer.from(tags.title)));
  if (tags.artist) items.push(item("\u00a9ART", 1, Buffer.from(tags.artist)));
  if (tags.album) items.push(item("\u00a9alb", 1, Buffer.from(tags.album)));
  if (tags.track) items.push(item("trkn", 0, Buffer.from([0, 0, 0, tags.track, 0, 12, 0, 0])));
  if (picture) items.push(item("covr", 14, picture));
  const ilst = box("ilst", ...items);
  const meta = box("meta", Buffer.alloc(4), ilst); // meta é "full box": 4 bytes de versão/flags
  const moov = box("moov", box("udta", meta));
  return Buffer.concat([box("ftyp", Buffer.from("M4A \0\0\0\0")), box("mdat", Buffer.alloc(64)), moov]);
}

module.exports = { PNG, id3, flac, oggOpus, mp4 };

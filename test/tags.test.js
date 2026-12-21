"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { readTags } = require("../tags");
const { PNG, id3, flac, oggOpus, mp4 } = require("./helpers");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radddio-tags-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

function file(name, buf) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, buf);
  return p;
}

const full = { title: "Título Ção", artist: "Artista", album: "Álbum", albumArtist: "AA", track: 3, disc: 2, year: 2019 };

test("ID3v2.3 em latin1", () => {
  const t = readTags(file("a.mp3", id3({ ...full, title: "Cafe", artist: "Bjork", album: "Debut" })));
  assert.equal(t.title, "Cafe");
  assert.equal(t.artist, "Bjork");
  assert.equal(t.track, 3);
});

test("ID3v2.3 em UTF-16 mantém acentos, faixa, disco e ano", () => {
  const t = readTags(file("b.mp3", id3({ ...full, utf16: true })));
  assert.equal(t.title, "Título Ção");
  assert.equal(t.album, "Álbum");
  assert.equal(t.albumArtist, "AA");
  assert.equal(t.track, 3);
  assert.equal(t.disc, 2);
  assert.equal(t.year, "2019");
});

test("ID3v2.4 (tamanhos synchsafe e TDRC)", () => {
  const t = readTags(file("c.mp3", id3({ ...full, utf16: true }, 4)));
  assert.equal(t.title, "Título Ção");
  assert.equal(t.year, "2019");
});

test("capa embutida no ID3 é devolvida como png", () => {
  const t = readTags(file("d.mp3", id3({ title: "x", picture: PNG })));
  assert.equal(t.picture.ext, "png");
  assert.ok(t.picture.data.equals(PNG));
});

test("picture:false pula a capa", () => {
  const t = readTags(file("e.mp3", id3({ title: "x", picture: PNG })), { picture: false });
  assert.equal(t.picture, null);
  assert.equal(t.title, "x");
});

test("FLAC: vorbis comments e capa", () => {
  const t = readTags(file("a.flac", flac({ TITLE: "Faixa", ARTIST: "Eu", ALBUM: "Disco", TRACKNUMBER: "7/10", DATE: "2020-01-02" }, PNG)));
  assert.equal(t.title, "Faixa");
  assert.equal(t.album, "Disco");
  assert.equal(t.track, 7);
  assert.equal(t.year, "2020");
  assert.equal(t.picture.ext, "png");
});

test("Ogg Opus: comentários na 2ª página", () => {
  const t = readTags(file("a.opus", oggOpus({ TITLE: "Opus Song", ARTIST: "Banda", ALBUM: "LP" })));
  assert.equal(t.title, "Opus Song");
  assert.equal(t.album, "LP");
});

test("MP4/M4A: ilst com título, faixa e capa (moov depois do mdat)", () => {
  const t = readTags(file("a.m4a", mp4({ title: "Música", artist: "Fulano", album: "Álbum M4A", track: 5 }, PNG)));
  assert.equal(t.title, "Música");
  assert.equal(t.artist, "Fulano");
  assert.equal(t.album, "Álbum M4A");
  assert.equal(t.track, 5);
  assert.equal(t.picture.ext, "png");
});

test("ID3v1 como último recurso", () => {
  const v1 = Buffer.alloc(128);
  v1.write("TAG", 0, "latin1");
  v1.write("Velha Guarda", 3, "latin1");
  v1.write("Artista Antigo", 33, "latin1");
  v1.write("Disco 80", 63, "latin1");
  v1.write("1984", 93, "latin1");
  const t = readTags(file("old.mp3", Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(300), v1])));
  assert.equal(t.title, "Velha Guarda");
  assert.equal(t.album, "Disco 80");
  assert.equal(t.year, "1984");
});

test("arquivo sem tag, vazio ou inexistente não quebra", () => {
  for (const p of [file("raw.wav", Buffer.alloc(200)), file("empty.mp3", Buffer.alloc(0)), path.join(dir, "nao-existe.mp3")]) {
    const t = readTags(p);
    assert.equal(t.title, "");
    assert.equal(t.picture, null);
  }
});

test("tag truncada/corrompida não lança exceção", () => {
  const bad = id3(full).subarray(0, 25);
  assert.doesNotThrow(() => readTags(file("trunc.mp3", bad)));
  assert.doesNotThrow(() => readTags(file("trunc.flac", flac({ TITLE: "x" }).subarray(0, 20))));
  assert.doesNotThrow(() => readTags(file("trunc.m4a", mp4({ title: "x" }).subarray(0, 30))));
});

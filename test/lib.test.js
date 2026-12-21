"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLib } = require("../lib");
const { PNG, id3 } = require("./helpers");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "radddio-lib-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function put(rel, tags = {}) {
  const p = path.join(root, "src", rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, id3(tags));
  return p;
}
const newLib = (name) => createLib(path.join(root, "data-" + name));
const src = (rel) => path.join(root, "src", rel);

test("pasta com 2+ faixas vira álbum, ordenado pela tag e não pelo nome do arquivo", async () => {
  put("A/z.mp3", { title: "Terceira", artist: "Banda", album: "Disco", track: 3 });
  put("A/a.mp3", { title: "Primeira", artist: "Banda", album: "Disco", track: 1, year: 2001 });
  put("A/m.mp3", { title: "Segunda", artist: "Banda", album: "Disco", track: 2 });
  const lib = newLib("1");
  const [al, ...rest] = await lib.importPaths([src("A")]);
  assert.equal(rest.length, 0);
  assert.equal(al.kind, "album");
  assert.equal(al.name, "Disco");
  assert.equal(al.artist, "Banda");
  assert.equal(al.year, "2001");
  assert.deepEqual(al.tracks.map((t) => t.name), ["Primeira", "Segunda", "Terceira"]);
  assert.deepEqual(al.tracks.map((t) => t.no), [1, 2, 3]);
  for (const t of al.tracks) assert.ok(fs.existsSync(t.file), "cópia da faixa existe");
  assert.ok(lib.inData(al.tracks[0].file));
});

test("sem tags, usa o nome da pasta e tira o número do início dos nomes", async () => {
  put("Meu Mix/10 - Juliet.mp3");
  put("Meu Mix/02 - Bravo.mp3");
  put("Meu Mix/01 - Alfa.mp3");
  const lib = newLib("2");
  const [al] = await lib.importPaths([src("Meu Mix")]);
  assert.equal(al.name, "Meu Mix");
  assert.deepEqual(al.tracks.map((t) => t.name), ["Alfa", "Bravo", "Juliet"]);
});

test("nomes que só parecem numerados não perdem o começo (5 Seconds...)", async () => {
  put("Misc/5 Seconds.mp3");
  put("Misc/Another.mp3");
  const lib = newLib("3");
  const [al] = await lib.importPaths([src("Misc")]);
  assert.ok(al.tracks.some((t) => t.name === "5 Seconds"));
});

test("cover.jpg da pasta vira a capa; capa embutida é o plano B", async () => {
  put("C1/a.mp3", { album: "Com Arquivo" });
  put("C1/b.mp3", { album: "Com Arquivo" });
  fs.writeFileSync(src("C1/cover.png"), PNG);
  put("C2/a.mp3", { album: "Com Embutida", picture: PNG });
  put("C2/b.mp3", { album: "Com Embutida" });
  const lib = newLib("4");
  const [a, b] = await lib.importPaths([src("C1"), src("C2")]);
  assert.ok(a.cover.endsWith("cover.png") && fs.existsSync(a.cover));
  assert.ok(b.cover.includes("embedded") && fs.existsSync(b.cover));
});

test("várias fotos sem nome de capa na pasta: não chuta nenhuma", async () => {
  put("Fotos/a.mp3");
  put("Fotos/b.mp3");
  fs.writeFileSync(src("Fotos/IMG_1.png"), PNG);
  fs.writeFileSync(src("Fotos/IMG_2.png"), PNG);
  const lib = newLib("5");
  const [al] = await lib.importPaths([src("Fotos")]);
  assert.equal(al.cover, "");
});

test("CD1/CD2 com a mesma tag de álbum viram um álbum só", async () => {
  put("Duplo/CD1/a.mp3", { title: "D1T1", album: "Duplo", track: 1 });
  put("Duplo/CD1/b.mp3", { title: "D1T2", album: "Duplo", track: 2 });
  put("Duplo/CD2/a.mp3", { title: "D2T1", album: "Duplo", track: 1 });
  const lib = newLib("6");
  const items = await lib.importPaths([src("Duplo")]);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].tracks.map((t) => t.name), ["D1T1", "D1T2", "D2T1"]);
});

test("artistas diferentes viram \"vários artistas\" e a faixa guarda o próprio artista", async () => {
  put("Coletanea/a.mp3", { title: "um", artist: "X", album: "Coletânea" });
  put("Coletanea/b.mp3", { title: "dois", artist: "Y", album: "Coletânea" });
  const lib = newLib("7");
  const [al] = await lib.importPaths([src("Coletanea")]);
  assert.equal(al.artist, "vários artistas");
  assert.deepEqual(al.tracks.map((t) => t.artist), ["X", "Y"]);
});

test("arquivos soltos: mesma tag de álbum agrupa, o resto fica como faixa", async () => {
  put("loose/1.mp3", { title: "um", album: "Mesmo" });
  put("loose/2.mp3", { title: "dois", album: "Mesmo" });
  put("loose/3.mp3", { title: "Solta", artist: "Eu" });
  const lib = newLib("8");
  const items = await lib.importPaths([src("loose/1.mp3"), src("loose/2.mp3"), src("loose/3.mp3")]);
  assert.deepEqual(items.map((i) => i.kind).sort(), ["album", "file"]);
  const file = items.find((i) => i.kind === "file");
  assert.equal(file.name, "Solta");
  assert.equal(file.artist, "Eu");
});

test("pasta com um só áudio vira faixa solta; arquivos que não são áudio são ignorados", async () => {
  put("Uma/so.mp3", { title: "Só" });
  fs.writeFileSync(src("Uma/notas.txt"), "oi");
  const lib = newLib("9");
  const items = await lib.importPaths([src("Uma")]);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "file");
  assert.deepEqual(await lib.importPaths([src("Uma/notas.txt")]), []);
});

test("importTracks devolve só as faixas, para acrescentar a um álbum", async () => {
  put("Extra/b.mp3", { title: "B", track: 2 });
  put("Extra/a.mp3", { title: "A", track: 1 });
  const lib = newLib("10");
  const tracks = await lib.importTracks([src("Extra")]);
  assert.deepEqual(tracks.map((t) => t.name), ["A", "B"]);
});

test("progresso é reportado de 1 até o total", async () => {
  put("Prog/a.mp3");
  put("Prog/b.mp3");
  const seen = [];
  const lib = createLib(path.join(root, "data-prog"), { progress: (p) => seen.push(`${p.done}/${p.total}`) });
  await lib.importPaths([src("Prog")]);
  assert.equal(seen[seen.length - 1], "2/2");
});

test("save/load faz ida e volta, aceita o formato antigo e guarda um .bak", async () => {
  const lib = newLib("11");
  await lib.save([
    { id: "1", kind: "file", name: "velha", file: "/x", cover: "" },          // formato v1
    { id: "2", kind: "album", name: "alb", tracks: [{ id: "t", file: "/y", name: "t" }, { nope: true }] },
    { id: "3", kind: "playlist", name: "pl" },
    { kind: "lixo" },
  ]);
  const items = await lib.load();
  assert.equal(items.length, 3);
  assert.equal(items[1].tracks.length, 1, "faixa inválida descartada");
  assert.deepEqual(items[2].refs, []);
  assert.ok(fs.existsSync(path.join(root, "data-11", "library.json.bak")));
});

test("deleteAsset só apaga dentro da pasta de dados", async () => {
  const lib = newLib("12");
  const outside = path.join(root, "fora.txt");
  fs.writeFileSync(outside, "x");
  await lib.deleteAsset(outside);
  assert.ok(fs.existsSync(outside), "arquivo fora da pasta de dados não é tocado");
  put("Del/a.mp3", { title: "a" });
  const [f] = await lib.importPaths([src("Del/a.mp3")]);
  await lib.deleteAsset(f.file);
  assert.ok(!fs.existsSync(f.file));
});

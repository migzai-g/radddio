const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createWatcher } = require("../watch");

test("importa só o que é novo e já terminou", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rad-"));
  const dir = path.join(root, "downloads");
  fs.mkdirSync(path.join(dir, "antigo"), { recursive: true });
  const w = createWatcher({
    dir, stateFile: path.join(root, "seen.json"), audio: new Set([".mp3"]),
    importPaths: async (p) => p, quietMs: 0,
  });
  assert.deepStrictEqual(await w.scan(), []);
  fs.mkdirSync(path.join(dir, "novo"));
  fs.writeFileSync(path.join(dir, "novo", "1.mp3"), "x");
  assert.deepStrictEqual(await w.scan(), []);
  assert.deepStrictEqual(await w.scan(), [path.join(dir, "novo")]);
  assert.deepStrictEqual(await w.scan(), []);
});

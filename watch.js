"use strict";
// Importa o que o Nicotine+ termina de baixar. A interface chama scan() de tempos em tempos.
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");

function createWatcher({ dir, stateFile, audio, importPaths, quietMs = 120000 }) {
  let seen = null;
  let busy = false;
  const last = new Map();

  async function files(p) {
    const st = await fsp.stat(p);
    if (!st.isDirectory()) return [[p, st]];
    const out = [];
    for (const n of await fsp.readdir(p)) {
      if (!n.startsWith(".")) out.push(...(await files(path.join(p, n))));
    }
    return out;
  }

  const entries = async () => {
    try { return (await fsp.readdir(dir)).filter((n) => !n.startsWith(".")); } catch { return []; }
  };
  const persist = () => fsp.writeFile(stateFile, JSON.stringify([...seen]));

  async function scan() {
    if (busy) return [];
    busy = true;
    try {
      if (!seen) {
        try {
          seen = new Set(JSON.parse(await fsp.readFile(stateFile, "utf8")));
        } catch {
          // primeira vez: o que já estava na pasta não é importado
          seen = new Set(await entries());
          await persist();
        }
      }
      const ready = [];
      for (const name of await entries()) {
        if (seen.has(name)) continue;
        let list;
        try { list = await files(path.join(dir, name)); } catch { continue; }
        if (!list.some(([f]) => audio.has(path.extname(f).toLowerCase()))) continue;
        const sig = list.map(([f, s]) => `${f}:${s.size}:${s.mtimeMs}`).sort().join("|");
        const newest = Math.max(...list.map(([, s]) => s.mtimeMs));
        if (last.get(name) === sig && Date.now() - newest >= quietMs) ready.push(name);
        last.set(name, sig);
      }
      if (!ready.length) return [];
      const items = await importPaths(ready.map((n) => path.join(dir, n)));
      ready.forEach((n) => seen.add(n));
      await persist();
      return items;
    } finally {
      busy = false;
    }
  }

  return { scan };
}

module.exports = { createWatcher };

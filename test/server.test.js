"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createLib } = require("../lib");
const { createServer } = require("../server");

test("servidor do celular: biblioteca, range e limites de acesso", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radddio-srv-"));
  const lib = createLib(dir);
  const file = path.join(dir, "tracks", "a.mp3");
  fs.writeFileSync(file, "0123456789");
  await lib.save([
    { id: "a", kind: "file", name: "A", file, cover: "" },
    { id: "fora", kind: "file", name: "F", file: __filename, cover: "" },
  ]);
  const server = createServer(lib);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  const get = (url, headers = {}, method = "GET") =>
    new Promise((resolve, reject) => {
      http.request({ port: server.address().port, host: "127.0.0.1", path: url, headers, method }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      }).on("error", reject).end();
    });

  const api = await get("/api/library");
  assert.strictEqual(api.status, 200);
  assert.ok(!api.body.includes(dir), "não expõe caminhos do disco");
  assert.strictEqual(JSON.parse(api.body)[0].file, "/media/a");
  const page = await get("/");
  assert.ok(page.body.includes('src="adapter.js"') && page.body.includes('href="mobile.css"'));
  assert.ok(!page.body.includes("file:"), "CSP do celular não libera file:");

  const part = await get("/media/a", { range: "bytes=2-5" });
  assert.strictEqual(part.status, 206);
  assert.strictEqual(part.body, "2345");
  assert.strictEqual(part.headers["content-range"], "bytes 2-5/10");
  assert.strictEqual((await get("/media/a", { range: "bytes=-3" })).body, "789");
  assert.strictEqual((await get("/media/a", { range: "bytes=50-" })).status, 416);

  assert.strictEqual((await get("/sw.js")).status, 200);
  assert.strictEqual((await get("/media/fora")).status, 404);
  assert.strictEqual((await get("/../main.js")).status, 404);
  assert.strictEqual((await get("/", { host: "site.exemplo.com" })).status, 403);
  assert.strictEqual((await get("/", { host: "pc.rede.ts.net" })).status, 200);
  assert.strictEqual((await get("/api/library", {}, "POST")).status, 405);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import worker from "../src/index.js";
import { environment, context, network, api } from "./helpers.mjs";

test("requests need a valid Access session away from localhost", async () => {
  const env = environment();
  network([]);
  assert.equal((await api(worker, env, "/api/state", {}, { host: "news.example.workers.dev" })).status, 403);
});

test("refuses changes sent from another site", async () => {
  const env = environment();
  network([]);
  const send = async (site) => {
    const ctx = context();
    const response = await worker.fetch(new Request("https://localhost/api/state", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": site }, body: "{}" }), env, ctx);
    await ctx.settle();
    return response.status;
  };
  assert.equal(await send("cross-site"), 403);
  assert.equal(await send("same-origin"), 200);
});

test("the service worker shell lists every app file exactly once", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const shell = [...sw.matchAll(/^\s+"(\/[^"]+)",?$/gm)].map((match) => match[1]);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const modules = [...html.matchAll(/(?:href|src)="(\/app\/[^"]+\.js)"/g)].map((match) => match[1]);
  assert.equal(new Set(shell).size, shell.length);
  for (const module of modules) assert.ok(shell.includes(module), module);
  for (const path of shell) assert.doesNotThrow(() => readFileSync(new URL(`../public${path === "/" ? "/index.html" : path}`, import.meta.url)), path);
});

test("the Content-Security-Policy allows the page's own inline scripts and no others", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const policy = readFileSync(new URL("../public/_headers", import.meta.url), "utf8").match(/Content-Security-Policy: (.+)/)[1];
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => `'sha256-${createHash("sha256").update(match[1]).digest("base64")}'`);
  assert.equal(
    policy,
    `default-src 'self'; script-src 'self' ${hashes.join(" ")}; style-src 'self'; font-src 'self'; img-src 'self' https: data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; trusted-types sw; require-trusted-types-for 'script'`
  );
});

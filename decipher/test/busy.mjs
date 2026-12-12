#!/usr/bin/env node
// An engine writing an answer does not answer /health: the harness must leave it alone, and start its own only once
// nothing listens any more. A stand-in holds the port without ever answering, then lets it go.
//
//   node busy.mjs          prints the engine starts in each half; exit 0 when there are none, then some
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "decipher-busy-"));
const cfg = JSON.parse(readFileSync(join(here, "test.config.json"), "utf8"));
cfg.url = "http://127.0.0.1:55898/v1";
Object.assign(cfg.engine, { port: 55898, watchSeconds: 1 });
cfg.retry.maxRetries = 100;
writeFileSync(join(dir, "config.json"), JSON.stringify(cfg));

const held = new Set();
const busy = createServer((s) => {
	held.add(s);
	s.on("error", () => {});
});
await new Promise((done) => busy.listen(55898, "127.0.0.1", done));

// the engine is node itself: "node serve ..." ends at once, so every start shows as one "the engine ended"
const p = spawn(process.execPath, [join(here, "..", "decipher.mjs"), "--effort", "low", "-p", "hi"], {
	env: { ...process.env, DECIPHER_CONFIG: join(dir, "config.json"), DECIPHER_ENGINE: process.execPath, DECIPHER_MODEL: "x", DECIPHER_TOKENIZER: "y" },
	stdio: ["ignore", "ignore", "pipe"],
});
let err = "";
p.stderr.on("data", (d) => (err += d));
const starts = () => (err.match(/the engine ended/g) || []).length;
const wait = (s) => new Promise((done) => setTimeout(done, s * 1000));

await wait(15);
const whileBusy = starts();
for (const s of held) s.destroy();
busy.close();
await wait(15);
const after = starts() - whileBusy;
console.log(JSON.stringify({ startsWhileBusy: whileBusy, startsOnceGone: after }));
p.kill();
rmSync(dir, { recursive: true, force: true });
process.exit(whileBusy === 0 && after > 0 ? 0 : 1);

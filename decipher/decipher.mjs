#!/usr/bin/env node
// The Decipher-neural harness: pi, for Decipher-neural only, in the same environment every run.
//
//   decipher [pi arguments ...]
//
// Every run writes the pinned config (decipher.config.json) into ~/.decipher-neural/agent, passes only the allowed
// environment variables on, and talks to one model: Decipher-neural on its local engine. With DECIPHER_ENGINE,
// DECIPHER_MODEL and DECIPHER_TOKENIZER set (DECIPHER_ADAPTER optional), the harness starts the engine itself and
// restarts it whenever it dies; the request retries (linear, then exponential, up to 100) cover the gap.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(process.env.DECIPHER_CONFIG || join(here, "decipher.config.json"), "utf8"));
const url = process.env.DECIPHER_URL || cfg.url;
// DECIPHER_SPARSE=<sparse config.json>: the engine's subquadratic sparse attention (recompute mode), a 2M context.
// DECIPHER_CONTEXT=<tokens>: a smaller context than the pinned one (a computer without an NVIDIA card keeps the cache in
// its own memory: 8192 needs about 3 GB beside the model). DECIPHER_DEVICE=gpu|cpu|auto: where the engine runs (auto,
// the default: the card when it has room, else the processor).
const sparse = process.env.DECIPHER_SPARSE;
const context = sparse ? 2097152 : Number(process.env.DECIPHER_CONTEXT) || cfg.contextWindow;
const device = process.env.DECIPHER_DEVICE || "auto";
if (!["gpu", "cpu", "auto"].includes(device)) {
	console.error(`decipher: DECIPHER_DEVICE is gpu, cpu or auto, not ${device}`);
	process.exit(2);
}

// One mode: Low, a short thought (the goal, 12/14: no Max). --effort low is accepted; everything else goes to pi unchanged.
const args = process.argv.slice(2);
let effort = cfg.effort;
for (let i = 0; i < args.length; i++) {
	if (args[i] === "--effort" || args[i] === "--thinking") {
		effort = args[i + 1];
		args.splice(i, 2);
		i--;
	}
}
if (effort !== "low") {
	console.error(`decipher: there is one effort, low, not ${effort}`);
	process.exit(2);
}

// Compaction fits the context in use, not only the pinned one: it starts while a whole answer still fits (five
// sixteenths of the window, at most the longest answer and its margin) and keeps about an eighth of the window verbatim
// (pi counts 4 characters a token and a session full of numbers has 2.5, so "an eighth" is nearly a fifth; a quarter
// left so little room that every other question compacted again). The pinned 4096 and 8192 under an 8192 context kept
// everything, so nothing was ever compacted (12/11).
const compaction = {
	reserveTokens: Math.min(Math.ceil((context * 5) / 16), cfg.maxTokens + 4096),
	keepRecentTokens: Math.min(cfg.compaction.keepRecentTokens, Math.floor(context / 8)),
};

// Decipher-neural's own system prompt in place of pi's, unless one is given (both measured: README, "Its prompt").
if (cfg.systemPrompt && !args.includes("--system-prompt")) args.unshift("--system-prompt", cfg.systemPrompt);

// The pinned agent directory: models.json and settings.json rewritten every run. A run set up otherwise (another config,
// URL or context) has a directory of its own, named by what differs, so two runs at once never read each other's files
// (12/11: a test run rewrote a long run's) and the same setup always finds its own sessions again.
const setup = [process.env.DECIPHER_CONFIG ? cfg : "", url, context];
const pinned = !process.env.DECIPHER_CONFIG && url === cfg.url && context === cfg.contextWindow;
const agentDir = join(homedir(), ".decipher-neural", pinned ? "agent" : `agent-${createHash("sha256").update(JSON.stringify(setup)).digest("hex").slice(0, 8)}`);
mkdirSync(agentDir, { recursive: true });
const sampling = { temperature: cfg.temperature, top_p: cfg.top_p, seed: cfg.seed };
const off = { off: null, minimal: null, low: "low", medium: null, high: null, xhigh: null, max: "max" };
writeFileSync(
	join(agentDir, "models.json"),
	JSON.stringify(
		{
			providers: {
				"decipher-neural": {
					name: "Decipher-neural",
					baseUrl: url,
					api: "openai-completions",
					apiKey: "local",
					models: [
						{
							id: cfg.model,
							name: "Decipher-neural",
							reasoning: true,
							thinkingLevelMap: off,
							input: ["text"],
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
							contextWindow: context,
							maxTokens: cfg.maxTokens,
							samplingParams: sampling,
						},
					],
				},
			},
		},
		null,
		"\t",
	),
);
writeFileSync(
	join(agentDir, "settings.json"),
	JSON.stringify(
		{
			defaultProvider: "decipher-neural",
			defaultModel: cfg.model,
			defaultThinkingLevel: effort,
			enabledModels: [`decipher-neural/${cfg.model}`],
			// The harness's schedule is the only one: the SDK's own retries are off.
			retry: { enabled: true, ...cfg.retry, provider: { maxRetries: 0 } },
			compaction: { enabled: true, ...compaction },
			enableAnalytics: false,
			quietStartup: true,
		},
		null,
		"\t",
	),
);

// Only the allowed environment goes on, to pi and to every tool it runs.
const env = {};
for (const k of cfg.envAllow) if (process.env[k] !== undefined) env[k] = process.env[k];
for (const [k, v] of Object.entries(process.env)) if (k.startsWith("DECIPHER_")) env[k] = v;
// The line the model reads at the end of every message of the user's (messages.ts withTurnReminder; README, "Over a long
// session"). DECIPHER_TURN_REMINDER= (empty) turns it off.
if (cfg.turnReminder && env.DECIPHER_TURN_REMINDER === undefined) env.DECIPHER_TURN_REMINDER = cfg.turnReminder;
// The tools as the model reads them, shorter than pi's own words for them (own-tools.ts).
if (cfg.tools) env.DECIPHER_TOOLS = JSON.stringify(cfg.tools);
// A command given no limit of its own stops after this long (the model may ask for more: a training run).
if (cfg.bashTimeoutSeconds && !env.DECIPHER_BASH_TIMEOUT) env.DECIPHER_BASH_TIMEOUT = String(cfg.bashTimeoutSeconds);
Object.assign(env, { DECIPHER_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" });

// The engine, when the harness is told where it is: started if nothing answers, restarted whenever it dies. What it
// says goes to ~/.decipher-neural/engine.log (the last 5 MB or so), so a failure can be read afterwards.
let engine;
const engineLog = join(homedir(), ".decipher-neural", "engine.log");
function openLog() {
	try {
		if (existsSync(engineLog) && statSync(engineLog).size > 5_000_000) renameSync(engineLog, `${engineLog}.1`);
		return openSync(engineLog, "a");
	} catch {
		return "ignore";
	}
}
let stopping = false;
async function healthy() {
	try {
		const r = await fetch(url.replace(/\/v1\/?$/, "/health"), { signal: AbortSignal.timeout(3000) });
		return r.ok && (await r.json()).status === "ok";
	} catch {
		return false;
	}
}
// An engine writing an answer serves nothing else, /health included: one that is listening is busy, not dead. A second
// one started beside it would load the whole model only to find the port taken (12/12: every 5 seconds, on a full card).
function listening() {
	const { hostname, port } = new URL(url);
	return new Promise((done) => {
		const s = connect({ host: hostname, port: Number(port) || 80 });
		const end = (up) => {
			s.destroy();
			done(up);
		};
		s.setTimeout(3000, () => end(true));
		s.on("connect", () => end(true));
		s.on("error", () => end(false));
	});
}
function startEngine() {
	const e = cfg.engine;
	const engineEnv = { ...env, RSI_DEVICE: device, RSI_BATCH: String(e.batch), RSI_PREALLOC: "1" };
	// 2M as measured (12/11): the output head on the processor, so an 8 GB card holds the page summaries
	if (sparse) {
		engineEnv.RSI_SPARSE = sparse;
		if (process.env.DECIPHER_HEAD_CPU !== "0") engineEnv.RSI_HEAD_CPU = "1";
	}
	if (process.env.DECIPHER_ADAPTER) engineEnv.RSI_LORA = process.env.DECIPHER_ADAPTER;
	// DECIPHER_HEADS=<heads.gguf>: the model's prediction heads; the text is the model's own, written sooner
	if (process.env.DECIPHER_HEADS) engineEnv.RSI_HEADS = process.env.DECIPHER_HEADS;
	// DECIPHER_THREADS=<n>: the processor threads the engine may use (a shared computer; all of them by default)
	if (process.env.DECIPHER_THREADS) engineEnv.RAYON_NUM_THREADS = process.env.DECIPHER_THREADS;
	// NVRTC ships beside the engine; only the engine is told where (the allowed environment leaves LD_LIBRARY_PATH out)
	if (process.platform !== "win32") engineEnv.LD_LIBRARY_PATH = [dirname(process.env.DECIPHER_ENGINE), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
	const log = openLog();
	engine = spawn(
		process.env.DECIPHER_ENGINE,
		["serve", process.env.DECIPHER_MODEL, process.env.DECIPHER_TOKENIZER, String(e.port), String(sparse ? 2097152 : Number(process.env.DECIPHER_CONTEXT) || e.context)],
		{ env: engineEnv, stdio: ["ignore", "ignore", log], windowsHide: true },
	);
	if (log !== "ignore") closeSync(log);
	engine.on("exit", (code) => {
		engine = undefined;
		if (!stopping) console.error(`decipher: the engine ended (${code}); restarting it (${engineLog})`);
	});
}
if (process.env.DECIPHER_ENGINE && process.env.DECIPHER_MODEL && process.env.DECIPHER_TOKENIZER) {
	const needed = async () => !(await healthy()) && !(await listening());
	if (await needed()) startEngine();
	// one look at a time: a slow one must not overlap the next and start two
	let looking = false;
	setInterval(async () => {
		if (stopping || engine || looking) return;
		looking = true;
		try {
			if ((await needed()) && !stopping && !engine) startEngine();
		} finally {
			looking = false;
		}
	}, cfg.engine.watchSeconds * 1000).unref();
}

// pi itself, for Decipher-neural only.
const cli = [join(here, "..", "packages", "coding-agent", "dist", "bundle", "cli.js"), join(here, "..", "packages", "coding-agent", "dist", "cli.js")].find(existsSync);
if (!cli) {
	console.error("decipher: build first (npm install && npm run build)");
	process.exit(1);
}
const pi = spawn(
	process.execPath,
	[cli, "--provider", "decipher-neural", "--model", cfg.model, "--thinking", effort, ...args],
	{ env, stdio: "inherit" },
);
// Ctrl+C belongs to pi (it reaches pi from the terminal directly); this launcher only outlives it to clean up.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => pi.kill());
pi.on("exit", (code) => {
	stopping = true;
	engine?.kill();
	process.exit(code ?? 1);
});

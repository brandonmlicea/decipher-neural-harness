#!/usr/bin/env node
// The Decipher-neural harness: pi, for Decipher-neural only, in the same environment every run.
//
//   decipher [--effort low|max] [pi arguments ...]
//
// Every run writes the pinned config (decipher.config.json) into ~/.decipher-neural/agent, passes only the allowed
// environment variables on, and talks to one model: Decipher-neural on its local engine. With DECIPHER_ENGINE,
// DECIPHER_MODEL and DECIPHER_TOKENIZER set (DECIPHER_ADAPTER optional), the harness starts the engine itself and
// restarts it whenever it dies; the request retries (linear, then exponential, up to 100) cover the gap.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

// --effort low|max (the only two levels); everything else goes to pi unchanged.
const args = process.argv.slice(2);
let effort = cfg.effort;
for (let i = 0; i < args.length; i++) {
	if (args[i] === "--effort" || args[i] === "--thinking") {
		effort = args[i + 1];
		args.splice(i, 2);
		i--;
	}
}
if (effort !== "low" && effort !== "max") {
	console.error(`decipher: effort is low or max, not ${effort}`);
	process.exit(2);
}

// The pinned agent directory: models.json and settings.json rewritten every run.
const agentDir = join(homedir(), ".decipher-neural", "agent");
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
			compaction: { enabled: true, ...cfg.compaction },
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
Object.assign(env, { DECIPHER_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" });

// The engine, when the harness is told where it is: started if nothing answers, restarted whenever it dies.
let engine;
let stopping = false;
async function healthy() {
	try {
		const r = await fetch(url.replace(/\/v1\/?$/, "/health"), { signal: AbortSignal.timeout(3000) });
		return r.ok && (await r.json()).status === "ok";
	} catch {
		return false;
	}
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
	engine = spawn(
		process.env.DECIPHER_ENGINE,
		["serve", process.env.DECIPHER_MODEL, process.env.DECIPHER_TOKENIZER, String(e.port), String(sparse ? 2097152 : Number(process.env.DECIPHER_CONTEXT) || e.context)],
		{ env: engineEnv, stdio: "ignore", windowsHide: true },
	);
	engine.on("exit", (code) => {
		engine = undefined;
		if (!stopping) console.error(`decipher: the engine ended (${code}); restarting it`);
	});
}
if (process.env.DECIPHER_ENGINE && process.env.DECIPHER_MODEL && process.env.DECIPHER_TOKENIZER) {
	if (!(await healthy())) startEngine();
	setInterval(async () => {
		if (!stopping && !engine && !(await healthy())) startEngine();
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

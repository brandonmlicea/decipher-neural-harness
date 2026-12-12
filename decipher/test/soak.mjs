#!/usr/bin/env node
// Decipher-neural working for hours through its own harness: one long RPC session (pi, through decipher.mjs) on
// deep-learning problems with exact answers, the engine killed on purpose every --kill-every minutes in the middle of
// a problem, so the harness's engine restart and its retries are exercised under real work, and the session's
// compaction as its context fills.
//
//   node soak.mjs <problems.jsonl> <out dir> <hours> [--kill-every 60] [--effort low|max] [--task-minutes 40]
//                 [--fresh] [--count n] [-- pi arguments ...]
//
// --fresh: a new session for every problem (the harness and the model on single questions, not a long run); --count: stop
// after so many problems. Arguments after -- go to pi (for example --system-prompt).
//
// Each problems line: {"id", "user", ...} (spec/dl_problems.py). The engine is the one decipher.mjs starts from
// DECIPHER_ENGINE, DECIPHER_MODEL, DECIPHER_TOKENIZER (DECIPHER_ADAPTER, DECIPHER_DEVICE, DECIPHER_CONTEXT,
// DECIPHER_THREADS as for any run). Written as it goes: <out>/answers.jsonl (a line a problem: id, start, seconds, the
// answer's text, retries and compactions during it, whether the engine was killed during it, timed out) and
// <out>/events.jsonl. Scored afterwards by neural-rsi/spec/soak_score.py.
import { spawn, execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const split = process.argv.indexOf("--");
const piArgs = split > 0 ? process.argv.splice(split).slice(1) : [];
const [problemsPath, out, hoursArg] = process.argv.slice(2);
const fresh = process.argv.includes("--fresh");
const opt = (name, dflt) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : dflt;
};
const hours = Number(hoursArg);
const killEvery = Number(opt("--kill-every", "60")) * 60_000;
const effort = opt("--effort", "low");
const count = Number(opt("--count", "0")) || Number.POSITIVE_INFINITY;
const taskLimit = Number(opt("--task-minutes", "40")) * 60_000;
if (!problemsPath || !out || !(hours > 0)) {
	console.error("node soak.mjs <problems.jsonl> <out dir> <hours> [--kill-every 60] [--effort low|max] [--task-minutes 40]");
	process.exit(2);
}
mkdirSync(join(out, "work"), { recursive: true });
const problems = readFileSync(problemsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const log = (file, row) => appendFileSync(join(out, file), `${JSON.stringify({ t: new Date().toISOString(), ...row })}\n`);
const port = JSON.parse(readFileSync(process.env.DECIPHER_CONFIG || join(here, "..", "decipher.config.json"), "utf8")).engine.port;

const pi = spawn(process.execPath, [join(here, "..", "decipher.mjs"), "--effort", effort, "--mode", "rpc", "--no-session", ...piArgs], {
	cwd: join(out, "work"),
	env: process.env,
	stdio: ["pipe", "pipe", "pipe"],
});
pi.stderr.on("data", (d) => log("events.jsonl", { kind: "stderr", text: String(d).slice(0, 500) }));
pi.on("exit", (code) => {
	log("events.jsonl", { kind: "harness-exit", code });
	process.exit(code ?? 1);
});

// JSONL on stdout, split on LF only (pi's framing).
let buf = "";
const waiting = new Map();
const listeners = new Set();
let seq = 0;
pi.stdout.setEncoding("utf8");
pi.stdout.on("data", (d) => {
	buf += d;
	let i;
	while ((i = buf.indexOf("\n")) >= 0) {
		const line = buf.slice(0, i).replace(/\r$/, "");
		buf = buf.slice(i + 1);
		if (!line) continue;
		let r;
		try {
			r = JSON.parse(line);
		} catch {
			continue;
		}
		if (r.type === "response" && r.id && waiting.has(r.id)) {
			waiting.get(r.id)(r);
			waiting.delete(r.id);
		}
		for (const f of listeners) f(r);
	}
});
function send(cmd) {
	const id = `s${++seq}`;
	return new Promise((resolve) => {
		waiting.set(id, resolve);
		pi.stdin.write(`${JSON.stringify({ id, ...cmd })}\n`);
	});
}

// The engine decipher.mjs started: killed by its port, as a crash would end it.
function killEngine() {
	const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match ' serve ' -and $_.CommandLine -match ' ${port} ' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`;
	try {
		return execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim();
	} catch (e) {
		return `failed: ${e.message.slice(0, 200)}`;
	}
}

const t0 = Date.now();
let nextKill = t0 + killEvery;
let n = 0;
while (Date.now() - t0 < hours * 3_600_000 && n < count) {
	if (fresh && n > 0) await send({ type: "new_session" });
	const p = problems[n % problems.length];
	n++;
	const start = Date.now();
	const seen = { retries: 0, retryFailed: 0, compactions: 0, tools: 0, killed: null };
	let settled;
	const done = new Promise((resolve) => (settled = resolve));
	const listen = (r) => {
		if (r.type === "auto_retry_start") seen.retries++;
		if (r.type === "auto_retry_end" && r.success === false) seen.retryFailed++;
		if (r.type === "compaction_end") seen.compactions++;
		if (r.type === "tool_execution_end") seen.tools++;
		if (r.type === "auto_retry_start" || r.type === "auto_retry_end" || r.type === "compaction_start" || r.type === "compaction_end")
			log("events.jsonl", { kind: r.type, problem: p.id, attempt: r.attempt, success: r.success, reason: r.reason, error: r.errorMessage || r.finalError });
		if (r.type === "agent_settled") settled(r);
	};
	listeners.add(listen);
	const killer =
		Date.now() >= nextKill
			? setTimeout(() => {
					seen.killed = killEngine();
					log("events.jsonl", { kind: "engine-killed", problem: p.id, pids: seen.killed });
					nextKill = Date.now() + killEvery;
				}, 20_000)
			: null;
	const accepted = await send({ type: "prompt", message: p.user });
	let timedOut = false;
	if (accepted.success && accepted.data?.disposition !== "handled") {
		const limit = new Promise((resolve) => setTimeout(() => resolve("timeout"), taskLimit));
		if ((await Promise.race([done, limit])) === "timeout") {
			timedOut = true;
			await send({ type: "abort" });
			await Promise.race([done, new Promise((r) => setTimeout(r, 60_000))]);
		}
	}
	if (killer) clearTimeout(killer);
	listeners.delete(listen);
	const text = (await send({ type: "get_last_assistant_text" })).data?.text ?? null;
	const stats = (await send({ type: "get_session_stats" })).data ?? {};
	log("answers.jsonl", {
		n,
		id: p.id,
		kind: p.kind,
		seconds: Math.round((Date.now() - start) / 1000),
		accepted: accepted.success,
		text,
		timedOut,
		...seen,
		sessionTokens: stats.tokens?.total ?? null,
		contextTokens: stats.contextUsage?.tokens ?? null,
	});
}
log("events.jsonl", { kind: "done", problems: n, hours });
pi.kill();
process.exit(0);

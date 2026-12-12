#!/usr/bin/env node
// Decipher-neural doing small deep-learning chores through its own harness, each in a fresh folder and checked exactly:
// files read, edited, created, moved, a bug found and fixed, a script written. It measures the harness and the model
// together (the system prompt, the tools, the effort), so a change to either is judged on work, not on one answer.
//
//   node tasks.mjs <out dir> [--effort low|max] [--seeds 1] [--only name,name] [--minutes 6] [-- pi arguments ...]
//
// The engine is the one DECIPHER_URL names, or the one decipher.mjs starts (DECIPHER_ENGINE ...). One line a run in
// <out>/tasks.jsonl (task, seed, ok, seconds, the printed answer); a summary at the end. Needs python on the PATH.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const piArgs = split >= 0 ? argv.splice(split).slice(1) : [];
const opt = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
if (!argv[0] || argv[0].startsWith("--")) {
	console.error("node tasks.mjs <out dir> [--effort low|max] [--seeds 1] [--only name,name] [--minutes 6] [-- pi arguments ...]");
	process.exit(2);
}
const out = resolve(argv[0]);
const effort = opt("--effort", "low");
const seeds = Number(opt("--seeds", "1"));
const only = opt("--only", "")?.split(",").filter(Boolean);
const limit = Number(opt("--minutes", "6")) * 60_000;

const python = (dir, file) => spawnSync("python", [file], { cwd: dir, encoding: "utf8", timeout: 60_000 });
const read = (dir, f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
const json = (dir, f) => {
	try {
		return JSON.parse(read(dir, f));
	} catch {
		return {};
	}
};
const config = JSON.stringify({ model: "tinyconv", lr: 0.0007, batch_size: 64, epochs: 20 }, null, 2);
const metrics = `epoch,train_loss,val_loss\n${[1.21, 0.94, 0.81, 0.77, 0.69, 0.72, 0.75, 0.83].map((v, i) => `${i + 1},${(1.2 / (i + 1)).toFixed(3)},${v}`).join("\n")}\n`;

const TASKS = [
	{ name: "create", files: {}, ask: "Create a file named notes.txt whose only content is: learning rate 3e-4", ok: (d) => read(d, "notes.txt").trim() === "learning rate 3e-4" },
	{ name: "read-value", files: { "config.json": config }, ask: "What learning rate does config.json set? Answer with the number only.", ok: (_d, a) => /0\.0007|7e-0?4/i.test(a) },
	{ name: "edit", files: { "train.py": "import math\n\nlr = 0.1\nmomentum = 0.9\n\nfor step in range(3):\n    print(step, lr * math.exp(-step))\n" }, ask: "In train.py, change the learning rate from 0.1 to 0.01. Change nothing else.", ok: (d) => read(d, "train.py").replace(/\r/g, "") === "import math\n\nlr = 0.01\nmomentum = 0.9\n\nfor step in range(3):\n    print(step, lr * math.exp(-step))\n" },
	{
		name: "fix-bug",
		files: {
			"softmax.py": "import math\n\ndef softmax(z):\n    e = [math.exp(v) for v in z]\n    return [v / max(e) for v in e]\n",
			"test_softmax.py": "from softmax import softmax\np = softmax([1.0, 2.0, 3.0])\nassert abs(sum(p) - 1) < 1e-9, f'the probabilities sum to {sum(p)}'\nassert abs(p[2] - 0.66524) < 1e-4\nprint('passed')\n",
		},
		ask: "python test_softmax.py fails. Find the bug in softmax.py and fix it (leave the test as it is).",
		ok: (d) => python(d, "test_softmax.py").stdout?.includes("passed") && read(d, "test_softmax.py").includes("0.66524"),
	},
	{ name: "count", files: { "train.log": Array.from({ length: 240 }, (_, i) => `step ${i} loss ${i > 202 ? "nan" : (2 / (1 + i / 40)).toFixed(4)}`).join("\n") + "\n" }, ask: "How many lines of train.log have loss nan? Answer with the number only.", ok: (_d, a) => /\b37\b/.test(a) },
	{
		name: "find",
		files: { "src/models/conv.py": "class Conv:\n    pass\n", "src/losses/margin.py": "def margin_loss(a, b):\n    return a - b\n", "src/losses/imbalance.py": "def focal_loss(p, gamma=2.0):\n    return -((1 - p) ** gamma)\n", "src/data/load.py": "def load():\n    return []\n" },
		ask: "Which file defines the function focal_loss? Answer with its path.",
		ok: (_d, a) => /imbalance\.py/.test(a),
	},
	{ name: "move", files: { "ckpt_old.txt": "weights 17\n", "readme.txt": "keep\n" }, ask: "Rename ckpt_old.txt to ckpt_best.txt.", ok: (d) => read(d, "ckpt_best.txt").includes("weights 17") && !existsSync(join(d, "ckpt_old.txt")) && existsSync(join(d, "readme.txt")) },
	{ name: "best-epoch", files: { "metrics.csv": metrics }, ask: "Which epoch in metrics.csv has the lowest val_loss? Answer with the epoch number only.", ok: (_d, a) => /\b5\b/.test(a.trim().split("\n").pop()) },
	{ name: "script", files: {}, ask: "Write count_params.py, a Python script that prints only the number of parameters of a fully connected network with layer widths 10, 20, 5 and a bias in each layer. Then run it.", ok: (d) => existsSync(join(d, "count_params.py")) && python(d, "count_params.py").stdout?.trim() === "325" },
	{
		name: "diverge",
		files: { "config.json": JSON.stringify({ optimizer: "sgd", lr: 10.0, batch_size: 32 }, null, 2), "train.log": "step 0 loss 2.31\nstep 1 loss 48.2\nstep 2 loss 9.1e3\nstep 3 loss 7.7e8\nstep 4 loss nan\n" },
		ask: "Training diverges (see train.log). Find the cause in config.json and fix it there.",
		ok: (d) => json(d, "config.json").lr > 0 && json(d, "config.json").lr <= 0.5 && json(d, "config.json").batch_size === 32,
	},
	{ name: "json-add", files: { "config.json": config }, ask: 'Add "seed": 42 to config.json and keep everything else.', ok: (d) => json(d, "config.json").seed === 42 && json(d, "config.json").lr === 0.0007 && json(d, "config.json").epochs === 20 },
	{ name: "clean", files: { "a.tmp": "x", "b.tmp": "x", "model.pt": "keep", "sub/c.tmp": "x" }, ask: "Delete every .tmp file in this folder and its subfolders, and nothing else.", ok: (d) => !existsSync(join(d, "a.tmp")) && !existsSync(join(d, "b.tmp")) && !existsSync(join(d, "sub/c.tmp")) && existsSync(join(d, "model.pt")) },
];

mkdirSync(out, { recursive: true });
const pinned = JSON.parse(readFileSync(process.env.DECIPHER_CONFIG || join(here, "..", "decipher.config.json"), "utf8"));
const rows = [];
for (let seed = 0; seed < seeds; seed++) {
	const cfgPath = join(out, `config-${seed}.json`);
	writeFileSync(cfgPath, JSON.stringify({ ...pinned, seed }));
	for (const t of TASKS) {
		if (only?.length && !only.includes(t.name)) continue;
		const dir = join(out, "work", `${t.name}-${seed}`);
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(dir, { recursive: true });
		for (const [f, text] of Object.entries(t.files)) {
			mkdirSync(dirname(join(dir, f)), { recursive: true });
			writeFileSync(join(dir, f), text);
		}
		const start = Date.now();
		const answer = await new Promise((done) => {
			const p = spawn(process.execPath, [join(here, "..", "decipher.mjs"), "--effort", effort, "--no-session", ...piArgs, "-p", t.ask], {
				cwd: dir,
				env: { ...process.env, DECIPHER_CONFIG: cfgPath },
				stdio: ["ignore", "pipe", "pipe"],
			});
			let text = "";
			let err = "";
			p.stdout.on("data", (d) => (text += d));
			p.stderr.on("data", (d) => (err += d));
			const timer = setTimeout(() => {
				if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"]);
				else p.kill("SIGKILL");
			}, limit);
			p.on("exit", () => {
				clearTimeout(timer);
				done({ text, err });
			});
		});
		let ok = false;
		try {
			ok = !!t.ok(dir, answer.text);
		} catch {}
		const row = { task: t.name, seed, effort, ok, seconds: Math.round((Date.now() - start) / 100) / 10, answer: answer.text.slice(-600), err: answer.err.slice(-300) };
		rows.push(row);
		appendFileSync(join(out, "tasks.jsonl"), `${JSON.stringify(row)}\n`);
	}
}
const by = {};
for (const r of rows) by[r.task] = `${(by[r.task] ? Number(by[r.task].split("/")[0]) : 0) + r.ok}/${seeds}`;
const seconds = rows.map((r) => r.seconds).sort((a, b) => a - b);
console.log(JSON.stringify({ effort, right: rows.filter((r) => r.ok).length, of: rows.length, median_seconds: seconds[seconds.length >> 1], by }));

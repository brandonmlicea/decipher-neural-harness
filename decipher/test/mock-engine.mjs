// A stand-in for Decipher-neural's engine: OpenAI-compatible, failing on purpose first.
//   node mock-engine.mjs <port> <mode> [fails]
// mode retry: the first <fails> requests fail in turn (dropped connection, 503, malformed reply, stream cut short),
//             then a tool call (bash: echo hi), then a final answer.
// mode overflow: every request gets a 400 context-length error.
// Every request is logged to stdout as one JSON line: time, reasoning_effort, sampling, outcome.
import { createServer } from "node:http";

const [port, mode = "retry", failsArg = "4"] = process.argv.slice(2);
const fails = Number(failsArg);
let n = 0;
const kinds = ["drop", "503", "malformed", "cut"];

function sse(res, chunks) {
	res.writeHead(200, { "Content-Type": "text/event-stream" });
	for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
	res.end("data: [DONE]\n\n");
}
const chunk = (delta, finish = null) => ({
	id: "mock",
	object: "chat.completion.chunk",
	created: 0,
	model: "decipher-neural",
	choices: [{ index: 0, delta, finish_reason: finish }],
});

createServer((req, res) => {
	if (req.url === "/health") return res.end(JSON.stringify({ status: "ok" }));
	let body = "";
	req.on("data", (d) => (body += d));
	req.on("end", () => {
		const q = JSON.parse(body || "{}");
		n++;
		const log = (outcome) =>
			console.log(JSON.stringify({ t: Date.now(), n, effort: q.reasoning_effort, temperature: q.temperature, top_p: q.top_p, seed: q.seed, model: q.model, outcome }));
		if (mode === "overflow") {
			log("400 overflow");
			res.writeHead(400, { "Content-Type": "application/json" });
			return res.end(JSON.stringify({ error: { message: "This model's maximum context length is 32768 tokens. However, your messages resulted in 40000 tokens. Please reduce the length of the messages.", type: "invalid_request_error", code: "context_length_exceeded" } }));
		}
		if (n <= fails) {
			const k = kinds[(n - 1) % kinds.length];
			log(k);
			if (k === "drop") return req.socket.destroy();
			if (k === "503") {
				res.writeHead(503, { "Content-Type": "application/json" });
				return res.end(JSON.stringify({ error: { message: "503 the sequence pool is full" } }));
			}
			if (k === "malformed") {
				res.writeHead(200, { "Content-Type": "text/event-stream" });
				return res.end('data: {"id":"mock","choices":[{"delta":{"content":"he\n\n');
			}
			res.writeHead(200, { "Content-Type": "text/event-stream" });
			res.write(`data: ${JSON.stringify(chunk({ role: "assistant", content: "par" }))}\n\n`);
			return req.socket.destroy();
		}
		const hadTool = (q.messages || []).some((m) => m.role === "tool");
		if (!hadTool && (q.tools || []).some((t) => t.function?.name === "bash")) {
			log("tool call");
			return sse(res, [
				chunk({ role: "assistant", reasoning_content: "I should run it." }),
				chunk({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "bash", arguments: JSON.stringify({ command: "echo hi" }) } }] }),
				chunk({}, "tool_calls"),
			]);
		}
		log("answer");
		sse(res, [chunk({ role: "assistant", reasoning_content: "Done." }), chunk({ content: "The command printed hi." }), chunk({}, "stop")]);
	});
}).listen(Number(port), "127.0.0.1", () => console.error(`mock engine on ${port}, mode ${mode}, fails ${fails}`));

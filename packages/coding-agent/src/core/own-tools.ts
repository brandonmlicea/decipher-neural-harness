/**
 * Decipher-neural: the tools as the model reads them, in half the words (decipher.config.json `tools`, passed as
 * DECIPHER_TOOLS). pi's descriptions took 733 of the 1,066 tokens in front of every question, and the more stood there, the
 * worse the model's simple answers were (12/13). The tools themselves, and how their arguments are checked, are pi's.
 */
interface FunctionTool {
	type: "function";
	function: { name: string; description?: string; parameters?: unknown };
}

const isFunctionTool = (t: unknown): t is FunctionTool =>
	typeof t === "object" && t !== null && typeof (t as FunctionTool).function?.name === "string";

export function withOwnTools(payload: unknown, own: string | undefined): unknown {
	if (!own || typeof payload !== "object" || payload === null) return payload;
	const tools = (payload as { tools?: unknown }).tools;
	if (!Array.isArray(tools)) return payload;
	const named = new Map((JSON.parse(own) as FunctionTool[]).map((t) => [t.function.name, t]));
	return { ...payload, tools: tools.map((t) => (isFunctionTool(t) ? (named.get(t.function.name) ?? t) : t)) };
}

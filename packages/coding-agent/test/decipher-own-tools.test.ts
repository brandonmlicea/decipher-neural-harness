import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withOwnTools } from "../src/core/own-tools.ts";
import { buildSystemPrompt } from "../src/core/system-prompt.ts";
import { createBashTool } from "../src/core/tools/bash.ts";
import { createEditTool } from "../src/core/tools/edit.ts";
import { createReadTool } from "../src/core/tools/read.ts";
import { createWriteTool } from "../src/core/tools/write.ts";

const tool = (name: string, description: string) => ({
	type: "function",
	function: { name, description, parameters: {} },
});

describe("the tools as the model reads them", () => {
	it("are the config's where it has them, and pi's otherwise", () => {
		const own = JSON.stringify([tool("bash", "Short.")]);
		const payload = { model: "m", tools: [tool("bash", "Long."), tool("grep", "Other.")] };
		expect(withOwnTools(payload, own)).toEqual({
			model: "m",
			tools: [tool("bash", "Short."), tool("grep", "Other.")],
		});
		expect(withOwnTools(payload, undefined)).toBe(payload);
		expect(withOwnTools({ model: "m" }, own)).toEqual({ model: "m" });
	});

	it("ask for the arguments pi's tools take", () => {
		const config = JSON.parse(
			readFileSync(new URL("../../../decipher/decipher.config.json", import.meta.url), "utf8"),
		);
		const pi = [createReadTool("."), createBashTool("."), createEditTool("."), createWriteTool(".")];
		expect(config.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(pi.map((t) => t.name));
		for (const [i, t] of pi.entries()) {
			const theirs = t.parameters as unknown as { properties: object; required?: string[] };
			const ours = config.tools[i].function.parameters;
			expect(Object.keys(ours.properties)).toEqual(Object.keys(theirs.properties));
			expect(ours.required).toEqual(theirs.required);
		}
	});

	it("come without a section about the model", () => {
		const model = { id: "decipher-neural", provider: "decipher-neural", name: "Decipher-neural" };
		process.env.DECIPHER_TOOLS = "[]";
		expect(buildSystemPrompt({ cwd: "/tmp", customPrompt: "Exact.", model })).toBe("Exact.\n\n<cwd>\n/tmp\n</cwd>");
		delete process.env.DECIPHER_TOOLS;
		expect(buildSystemPrompt({ cwd: "/tmp", customPrompt: "Exact.", model })).toContain("<model>");
	});
});

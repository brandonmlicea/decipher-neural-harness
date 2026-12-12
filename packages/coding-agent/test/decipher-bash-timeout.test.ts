import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../src/core/system-prompt.ts";
import { createBashTool } from "../src/core/tools/bash.ts";

// Decipher-neural, 12/12: told only "C:/Users/...", the model looked in "/Users/...", found nothing and ran "find /";
// with no limit on the command the session never came back.
describe("a command given no timeout", () => {
	afterEach(() => {
		delete process.env.DECIPHER_BASH_TIMEOUT;
	});

	it("stops at DECIPHER_BASH_TIMEOUT and says how to give more", async () => {
		process.env.DECIPHER_BASH_TIMEOUT = "2";
		const started = Date.now();
		const run = createBashTool(tmpdir()).execute("1", { command: "echo begun; sleep 60" });
		await expect(run).rejects.toThrow(/begun[\s\S]*timed out after 2 seconds \(the default: give a longer timeout/);
		expect(Date.now() - started).toBeLessThan(30_000);
	}, 40_000);

	it("keeps the limit it was given", async () => {
		process.env.DECIPHER_BASH_TIMEOUT = "1";
		const result = await createBashTool(tmpdir()).execute("1", { command: "sleep 3; echo whole", timeout: 60 });
		expect(JSON.stringify(result.content)).toContain("whole");
	}, 90_000);
});

describe("the working folder in the prompt", () => {
	it("is also named as Git Bash names it on Windows", () => {
		expect(buildSystemPrompt({ cwd: "C:\\Users\\me\\run", customPrompt: "Exact." })).toContain(
			"<cwd>\nC:/Users/me/run\nIn bash it is /c/Users/me/run. Commands start there: use relative paths.\n</cwd>",
		);
		expect(buildSystemPrompt({ cwd: "/home/me/run", customPrompt: "Exact." })).toContain(
			"<cwd>\n/home/me/run\n</cwd>",
		);
	});
});

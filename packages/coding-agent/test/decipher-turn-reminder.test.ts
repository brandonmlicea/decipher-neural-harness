import { describe, expect, it } from "vitest";
import { convertToLlm, createCompactionSummaryMessage, withTurnReminder } from "../src/core/messages.ts";

describe("the line added to every message of the user's", () => {
	const user = (content: string | { type: "text"; text: string }[]) => ({
		role: "user" as const,
		content,
		timestamp: 1,
	});

	it("ends what the user wrote, on every turn, and leaves the stored messages alone", () => {
		const stored = [user("How many are 3 x 4?"), user([{ type: "text", text: "And 5 x 6?" }])];
		const sent = convertToLlm(withTurnReminder(stored, "Compute it."));
		expect(sent.map((m) => m.content)).toEqual([
			"How many are 3 x 4?\n\nCompute it.",
			[{ type: "text", text: "And 5 x 6?\n\nCompute it." }],
		]);
		expect(stored[0].content).toBe("How many are 3 x 4?");
		expect(stored[1].content).toEqual([{ type: "text", text: "And 5 x 6?" }]);
	});

	it("is not added to a question with nothing to compute", () => {
		const messages = [user("Why does batch norm behave badly with batch size 2?"), user("What does dropout do?")];
		expect(convertToLlm(withTurnReminder(messages, "Compute it."))).toEqual(convertToLlm(messages));
	});

	it("is not added to a summary, and nothing is added without one", () => {
		const summary = createCompactionSummaryMessage("what was done", 100, new Date(1).toISOString());
		expect(JSON.stringify(convertToLlm(withTurnReminder([summary], "Compute it.")))).not.toContain("Compute it.");
		const messages = [user("How many are 3 x 4?")];
		expect(withTurnReminder(messages, undefined)).toBe(messages);
		expect(withTurnReminder(messages, "")).toBe(messages);
	});
});

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { describe, expect, it } from "vitest";
import { isRepeatedCall, REPEAT_NOTE } from "../src/core/repeat-note.ts";

const call = (id: string, command: string) =>
	({
		role: "assistant",
		content: [{ type: "toolCall", id, name: "bash", arguments: { command } }],
	}) as unknown as AgentMessage;
const result = (id: string, text: string) =>
	({
		role: "toolResult",
		toolCallId: id,
		toolName: "bash",
		content: [{ type: "text", text }],
	}) as unknown as AgentMessage;
const user = (content: string) => ({ role: "user", content, timestamp: 1 }) as AgentMessage;
const again = (id: string, command: string) => ({ id, name: "bash", args: { command } });
const text = (t: string) => [{ type: "text" as const, text: t }];

describe("a tool call made again", () => {
	const before = [user("How many?"), call("1", "python -c 'print(5)'"), result("1", "5\n")];

	it("with the same result is noticed, also after the note was added", () => {
		expect(
			isRepeatedCall(
				[...before, call("2", "python -c 'print(5)'")],
				again("2", "python -c 'print(5)'"),
				text("5\n"),
			),
		).toBe(true);
		const noted = [...before, call("2", "x"), result("2", `7\n${REPEAT_NOTE}`)];
		expect(isRepeatedCall([...noted, call("3", "x")], again("3", "x"), text("7"))).toBe(true);
	});

	it("with another result, other arguments or after a new message is not", () => {
		expect(isRepeatedCall(before, again("2", "python -c 'print(5)'"), text("6\n"))).toBe(false);
		expect(isRepeatedCall(before, again("2", "python -c 'print(6)'"), text("5\n"))).toBe(false);
		expect(isRepeatedCall([...before, user("Again please")], again("2", "python -c 'print(5)'"), text("5\n"))).toBe(
			false,
		);
		expect(isRepeatedCall([user("How many?"), call("1", "ls")], again("1", "ls"), text("a"))).toBe(false);
	});
});

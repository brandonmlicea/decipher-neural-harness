import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";

/**
 * Decipher-neural: what the model is told when a tool call it has made since the user's last message is made again with
 * the same arguments and gives the same result. A small model follows its own last answers: it was seen sending one
 * command six times, reading the same output each time, until its turns ran out (12/12).
 */
export const REPEAT_NOTE =
	"(You have made this same call before and it gave this same result. Do not make it again: answer from it, or do something different.)";

const textOf = (content: readonly (TextContent | ImageContent)[]): string =>
	content
		.map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
		.join("\n")
		.replace(REPEAT_NOTE, "")
		.trim();

export function isRepeatedCall(
	messages: readonly AgentMessage[],
	call: { id: string; name: string; args: unknown },
	content: readonly (TextContent | ImageContent)[],
): boolean {
	const args = JSON.stringify(call.args);
	const result = textOf(content);
	const same = new Set<string>();
	const start = messages.findLastIndex((m) => m.role === "user");
	for (const m of messages.slice(start + 1)) {
		if (m.role === "assistant") {
			for (const c of m.content) {
				if (
					c.type === "toolCall" &&
					c.id !== call.id &&
					c.name === call.name &&
					JSON.stringify(c.arguments) === args
				) {
					same.add(c.id);
				}
			}
		} else if (m.role === "toolResult" && same.has(m.toolCallId) && textOf(m.content) === result) {
			return true;
		}
	}
	return false;
}

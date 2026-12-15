export type InboxCommand =
  | { type: "text"; body: string }
  | { type: "intervene"; body: string }
  | { type: "release" }
  | { type: "help" }
  | { type: "unknown"; command: string };

export const COMMAND_HINTS = [
  { command: "/intervene", description: "Take over this chat" },
  { command: "/intervene <message>", description: "Take over and send a custom reply" },
  { command: "/release", description: "Return the chat to automatic mode" },
  { command: "/help", description: "Show the available commands" },
] as const;

export function parseInboxCommand(input: string): InboxCommand {
  const text = input.trim();
  if (!text.startsWith("/")) return { type: "text", body: text };

  const firstSpace = text.search(/\s/);
  const head = (firstSpace === -1 ? text : text.slice(0, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? "" : text.slice(firstSpace).trim();

  if (head === "/intervene") return { type: "intervene", body: rest };
  if (head === "/release") return { type: "release" };
  if (head === "/help") return { type: "help" };
  return { type: "unknown", command: head };
}

"use client";

import React from "react";
import Markdown from "../Markdown";

/**
 * @-mention body renderer (split from MessageItem.tsx — 400-line rule).
 * Renders @Name spans for stored mention ids: accent pill for self-mentions,
 * subtle pill for others. Each id consumes its first remaining occurrence;
 * unknown ids (member left) stay plain text, untouched.
 */
export function renderBodyWithMentions(
  body: string,
  mentions: string[] | undefined,
  names: Map<string, string>,
  selfIds: string[],
): React.ReactNode {
  const tags = (mentions ?? [])
    .map((id) => ({ id, name: names.get(id) }))
    .filter((t): t is { id: string; name: string } => !!t.name);
  if (tags.length === 0) return <Markdown text={body} />;
  const parts: React.ReactNode[] = [];
  let rest = body;
  let key = 0;
  const remaining = [...tags];
  for (;;) {
    let best: { i: number; at: number } | null = null;
    for (let i = 0; i < remaining.length; i++) {
      const at = rest.toLowerCase().indexOf(`@${remaining[i].name.toLowerCase()}`);
      if (at >= 0 && (!best || at < best.at)) best = { i, at };
    }
    if (!best) break;
    const [tag] = remaining.splice(best.i, 1);
    if (best.at > 0) parts.push(<Markdown key={key++} text={rest.slice(0, best.at)} />);
    const self = selfIds.includes(tag.id);
    parts.push(
      <span
        key={key++}
        title={tag.name}
        className={
          self
            ? "rounded px-1 font-semibold text-[var(--chat-accent)]"
            : "rounded bg-[var(--chat-active)] px-1 font-semibold text-[var(--chat-text)]"
        }
        style={self ? { backgroundColor: "color-mix(in srgb, var(--chat-accent) 16%, transparent)" } : undefined}
      >
        @{tag.name}
      </span>,
    );
    rest = rest.slice(best.at + tag.name.length + 1);
  }
  if (rest) parts.push(<Markdown key={key++} text={rest} />);
  return <>{parts}</>;
}

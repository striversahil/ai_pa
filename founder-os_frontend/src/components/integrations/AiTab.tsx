"use client";

// AiTab.tsx — the AI half of the Integrations page. It does not keep a second
// copy of the provider pool: the SAME manifest-driven panel that used to live in
// Settings is mounted here, so keys, health, strategy and live tests have one
// owner and one source of truth (Setting ai:providers).

import React from "react";
import { Sparkles } from "lucide-react";
import { AiGatewayPanel } from "@/components/settings/ai-gateway/AiGatewayPanel";

export function AiTab() {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-3.5 py-3 shadow-[var(--shadow-soft)]">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-violet)]/12 text-[var(--color-violet)]"><Sparkles size={14} /></span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-[var(--text-primary)]">AI providers are integrations</p>
          <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            Every OpenAI-compatible provider is an account here: add several, disable one without deleting it,
            test a key live, and choose how the single <code className="font-mono">/api/ai/complete</code> endpoint rotates keys.
          </p>
        </div>
      </div>
      <AiGatewayPanel />
    </div>
  );
}

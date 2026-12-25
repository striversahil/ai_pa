// Extracted verbatim from ai-gateway.ts by scripts/refactor/split-module.mjs.
// ai-gateway.ts re-exports everything public here, so existing imports keep working.


// ── Provider registry ────────────────────────────────────────────────────────
export interface ProviderConfig {
  id: string;
  baseURL: string;
  extraParams?: Record<string, unknown>;
  /** Operator default headers (OpenAI SDK `default_headers`): merged into every
   *  outbound request for this provider. Auth/transport headers are owned by
   *  the gateway and rejected by the Setting validator. */
  headers?: Record<string, string>;
  supportsReasoning: boolean;
  /** Reasoning object switch (`reasoning: { enabled: true }`). */
  reasoningObject?: boolean;
  jsonMode?: { type: 'json_object' };
  defaultModel: string;
  /** Ordered models for this ONE provider/account (primary first, max 12).
   * The chain resolves one leg per model and rotates them on `ai:strategy`;
   * `defaultModel` mirrors the first entry. */
  models: string[];
  /** Used when a request carries image parts and no explicit model is set. */
  visionModel?: string;
}

// ── Key identity + health ────────────────────────────────────────────────────
export interface AiKey {
  id: string;
  provider: string;
  key: string;
  label: string;
  /** Runtime health: false = the provider rejected this key (401/403).
   *  Never persisted; resets with the isolate. */
  enabled: boolean;
  /** Operator/health switch from Setting `ai:providers` (providers[].keys[].
   *  enabled === false). Persisted, so a disabled key stays out of pool
   *  selection across isolates and cold starts. */
  allowed: boolean;
  failures: number;
  cooldownUntil: number;
  lastError: string | null;
  lastFailureAt: number;
  lastUsedAt: number;
  successCount: number;
}

export type KeyHealth = Pick<
  AiKey,
  'id' | 'label' | 'provider' | 'enabled' | 'allowed' | 'failures' | 'cooldownUntil' | 'lastError' | 'lastUsedAt' | 'successCount'
>;

// ── Request / response ───────────────────────────────────────────────────────
export interface TextPart { type: 'text'; text: string }

export interface ImagePart { type: 'image_url'; image_url: { url: string } }

export type MessageContent = string | Array<TextPart | ImagePart>;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: MessageContent;
  /** Tool-result linkage (agentic loops). Passed through verbatim. */
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  /** Assistant deliberation echo (reasoning models): passed through verbatim
   *  so tool chains continue mid-thought instead of re-deriving. */
  reasoning?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  temperature?: number;
  /** Ignored: every gateway call runs to the model's own maximum output. */
  maxTokens?: number;
  provider?: string;
  keyId?: string;
  /**
   * Conversation affinity (e.g. `enquiry:chat:<id>:<user>`). When set, the
   * gateway pins this request stream to ONE key via consistent hashing, so
   * provider-side prefix-cache / Cloudflare AI Gateway cache affinity is
   * preserved across turns — keys are NOT rotated mid-conversation while the
   * pinned key stays healthy. On 429/5xx the pinned key cools and the ring
   * probe transparently fails over to the next key. Omit for one-shot calls
   * (extraction, runners): those spread randomly across the healthiest tier.
   * Generic — works for every current and future provider in PROVIDERS.
   */
  sessionKey?: string;
  /** Retry even while a key is cooling down. Only the buffered retry after a
   *  refused stream sets this: the cooldown was earned by the STREAM endpoint,
   *  and the buffered endpoint is a different leg that may still answer. */
  ignoreCooldown?: boolean;
  /** Per-attempt wall-clock cap (ms). Defaults to 60s (non-stream) / 120s
   *  (stream). A hung attempt aborts and the request rotates immediately. */
  timeoutMs?: number;
  /** First-token deadline (stream) or first-byte deadline (non-stream), ms.
   *  When exceeded the attempt aborts and the SAME request rotates to the
   *  next key/provider at once. Defaults: 20s stream, 30s non-stream. */
  ttftMs?: number;
  /** Max key/provider attempts for this request. Defaults: 6 pool-wide,
   *  3 when a provider leg is pinned, 1 for a pinned key (playground probe). */
  maxAttempts?: number;
  /** Wall-clock budget across every attempt (default 300s pool-wide,
   *  120s provider-pinned). Stops a chain of slow providers from hanging. */
  totalTimeoutMs?: number;
  /** Probe cap for the pre-fallback primary model only (ms). Lets callers
   *  sample an advanced-but-flaky model cheaply: the FIRST attempt(s) on the
   *  requested model abort fast, while post-fallback attempts use timeoutMs.
   *  E.g. { model: 'large-model', probeTimeoutMs: 8000, timeoutMs: 20000 }
   *  tests the primary for 8s, then serves from the fallback with a 20s budget. */
  probeTimeoutMs?: number;
  json?: boolean;
   model?: string;
   reasoningEffort?: 'low' | 'medium' | 'high';
   /** Suppress chain-of-thought (no `reasoning` param sent): for
    *  classification/extraction calls where thinking tokens are pure billed
    *  overhead with zero UI use. Chat leaves this unset (thinking dropdown). */
   reasoningOff?: boolean;
   /** Per-request provider body params, merged over provider.extraParams
    *  (e.g. OpenRouter `{ provider: { only: [...], allow_fallbacks: true } }`
    *  routing for the paid chat lane). */
   extraParams?: Record<string, unknown>;
   signal?: AbortSignal;
  /** Telemetry origin: "app" (default) or "playground" (Settings probe).
   *  Playground rows stay in the call ledger but never move key health. */
  source?: string;
  /** OpenAI-style function tools (passed through verbatim). */
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | { type: 'function'; function: { name: string } };
}

export interface CompletionResult {
  content: string;
  provider: string;
  keyId: string;
  model: string;
  jsonParsed: boolean;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  toolCalls?: ToolCall[];
  /** Assistant reasoning text (`message.reasoning`), when present. */
  reasoning?: string;
  /** Provider stop reason (`choices[0].finish_reason`) — lets callers tell
   *  "model chose silence" apart from "cut off by max_tokens" (length). */
  finishReason?: string;
}

/** OpenRouter Decisions API (`POST /api/v1/decisions`) request. Decision models
 *  such as `typesafe/jev-1.16` reject the chat-completions endpoint (400). */
export interface DecisionRequest {
  model: string;
  questions: Record<string, unknown>;
  state?: string;
  provider?: string;
  keyId?: string;
  sessionKey?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  totalTimeoutMs?: number;
  source?: string;
}

export interface DecisionResult {
  answers: Record<string, any>;
  model: string;
  provider: string;
  keyId: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

/**
 * vision-intake.ts — Worker-native vision intake (no GH Actions).
 *
 * Awaited inline by the write routes (no waitUntil, no sweeper) over the
 * single AI gateway chain (Setting `ai:providers` order).
 *   Call 1 SEGMENT (vision+text, NO catalogue): splits unstructured text +
 *   enquiry/item images into verbatim line items. The model never sees KYP
 *   so it cannot hallucinate catalogue names or drop lines to fit them.
 *   Imageless enquiries already ride text-only here (buildVisionUserContent
 *   returns plain text with no image parts — same model, zero image tokens).
 *   Call 2 LOOKUP (AI-first, batched): the shared catalogue resolver
 *   (`product-line/ai-resolve.ts`) takes eligible stored rows in bounded
 *   batches (chunked so large 30+ item enquiries do not hang on classifying);
 *   exact canonical identity is a free shortcut, otherwise the model returns
 *   a validated active productId from the LIVE Product Line catalogue
 *   (aliases are prompt hints only; confidence >= 0.65; misses stay
 *   Uncategorized — no alias/substring/token/grade matcher). Lookup fills the
 *   category/kyp/productId side-fields only — verbatim wording is untouched.
 *   Stored rows carry a stable `lineId`, and phase 2 guards mid-flight edits
 *   with a snapshot signature + fresh read before merging.
 *
 * This path is fast (<4s typical, edge), handles the same `aiBulkText` vs
 * description branching as the legacy GH runner, and applies fill-empty-only
 * semantics via the shared `applyIntakeBulkResult` helper.
 *
 * RETIRED: Pinecone price-memory (embeddings + per-category namespaces) was
 * removed — pricing now comes exclusively from live product-line VendorRates
 * via the shared catalogue resolver (product-line/ai-resolve.ts). The intake
 * KV payload keeps `suggestions: []` / `candidates: []` so the sales UI
 * contract is unchanged.
 */


// Pieces split into ./vision-intake-parts/ (importable on their own); re-exported for compat.
export { runVisionIntake } from "./vision-intake-parts/io";



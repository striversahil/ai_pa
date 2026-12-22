// tokens.ts — the design-token class strings shared by every workspace sheet.
// Theme-aware via app CSS vars; no literal colours so light/dark both work.
export const panel = "bg-[var(--bg-card)] border border-[var(--border-card)] rounded-2xl";

export const field = "w-full px-3 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors";

export const label = "block text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]";

export const primaryBtn = "inline-flex min-h-11 md:min-h-0 items-center justify-center gap-1.5 px-3.5 py-2 bg-brand-indigo text-white font-bold text-xs rounded-xl hover:opacity-90 disabled:opacity-40 cursor-pointer border-0 transition-opacity";

export const ghostBtn = "inline-flex min-h-11 md:min-h-0 items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--border-card)] hover:bg-[var(--bg-input)] font-bold text-xs rounded-xl cursor-pointer bg-transparent text-[var(--text-primary)] transition-colors";

export const dangerBtn = "inline-flex min-h-11 md:min-h-0 items-center justify-center gap-1.5 px-3 py-1.5 font-bold text-xs rounded-xl cursor-pointer border border-[color-mix(in_srgb,var(--color-danger)_30%,transparent)] text-[var(--color-danger)] hover:bg-[var(--color-danger)] hover:text-white bg-transparent transition-colors";

export const iconBtn = "inline-flex h-11 w-11 md:h-7 md:w-7 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] cursor-pointer bg-transparent border-0 transition-colors";

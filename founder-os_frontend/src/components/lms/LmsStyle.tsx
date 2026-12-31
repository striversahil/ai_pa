"use client";

// LmsStyle.tsx — scoped visual identity + motion kit for Sales Academy.
// Nothing here changes the rest of the CRM: every rule is under .lms-shell.
import React from 'react';

export default function LmsStyle() {
  return (
    <style>{`
      .lms-shell {
        --lms-bg: #f6f2e9;
        --lms-bg-2: #fdfbf6;
        --lms-surface: rgba(255,255,255,.86);
        --lms-surface-solid: #ffffff;
        --lms-ink: #1b1d2b;
        --lms-muted: #63677a;
        --lms-line: rgba(27,29,43,.10);
        --lms-accent: #6366f1;
        --lms-accent-2: #8b5cf6;
        --lms-emerald: #10b981;
        --lms-amber: #f59e0b;
        --lms-rose: #f43f5e;
        --lms-glow: rgba(99,102,241,.18);
        position: relative; isolation: isolate; overflow: hidden;
        border-radius: 28px; padding: 18px;
        color: var(--lms-ink);
        background:
          radial-gradient(900px 380px at 10% -10%, var(--lms-glow), transparent 60%),
          radial-gradient(700px 360px at 95% 0%, rgba(139,92,246,.14), transparent 65%),
          linear-gradient(160deg, var(--lms-bg), var(--lms-bg-2));
        border: 1px solid var(--lms-line);
        box-shadow: 0 24px 70px rgba(21,24,44,.10);
      }
      .dark .lms-shell {
        --lms-bg: #0b1020;
        --lms-bg-2: #11162b;
        --lms-surface: rgba(22,28,50,.72);
        --lms-surface-solid: #151b33;
        --lms-ink: #eef0ff;
        --lms-muted: #9aa3c0;
        --lms-line: rgba(255,255,255,.09);
        --lms-glow: rgba(99,102,241,.26);
        box-shadow: 0 30px 90px rgba(0,0,0,.36);
      }
      .lms-shell * { box-sizing: border-box; }
      .lms-aurora { position:absolute; inset:-20% -10% auto; height:380px; z-index:-1; pointer-events:none;
        background: radial-gradient(circle at 20% 40%, rgba(99,102,241,.22), transparent 42%),
          radial-gradient(circle at 75% 30%, rgba(16,185,129,.16), transparent 40%);
        filter: blur(18px); animation: lmsAurora 16s ease-in-out infinite alternate; }
      @keyframes lmsAurora { from { transform: translate3d(-2%, -2%, 0) scale(1); opacity:.75; } to { transform: translate3d(2%, 3%, 0) scale(1.06); opacity:1; } }
      .lms-surface { background: var(--lms-surface); border: 1px solid var(--lms-line); backdrop-filter: blur(14px); }
      .lms-card { transition: transform .22s cubic-bezier(.22,1,.36,1), box-shadow .22s ease, border-color .22s ease; }
      .lms-card:hover { transform: translateY(-3px); box-shadow: 0 18px 44px rgba(24,27,56,.14); border-color: color-mix(in srgb, var(--lms-accent) 34%, var(--lms-line)); }
      .lms-enter { animation: lmsEnter .38s cubic-bezier(.22,1,.36,1) both; }
      @keyframes lmsEnter { from { opacity:0; transform: translateY(10px); } to { opacity:1; transform:none; } }
      .lms-stage-next { animation: lmsStageNext .34s cubic-bezier(.22,1,.36,1) both; }
      .lms-stage-prev { animation: lmsStagePrev .34s cubic-bezier(.22,1,.36,1) both; }
      @keyframes lmsStageNext { from { opacity:0; transform: translateX(22px); } to { opacity:1; transform:none; } }
      @keyframes lmsStagePrev { from { opacity:0; transform: translateX(-22px); } to { opacity:1; transform:none; } }
      .lms-stagger { animation: lmsEnter .36s cubic-bezier(.22,1,.36,1) both; animation-delay: calc(var(--lms-i, 0) * 55ms); }
      .lms-conv-turn { animation: lmsTurn .36s cubic-bezier(.22,1,.36,1) both; animation-delay: calc(var(--lms-i, 0) * 65ms); }
      @keyframes lmsTurn { from { opacity:0; transform: translateY(10px) scale(.99); } to { opacity:1; transform:none; } }
      .lms-ring-fill { transition: stroke-dashoffset .65s cubic-bezier(.22,1,.36,1); }
      .lms-pop { animation: lmsPop .36s cubic-bezier(.22,1,.36,1) both; }
      @keyframes lmsPop { 0% { opacity:0; transform: scale(.88); } 65% { transform: scale(1.04); } 100% { opacity:1; transform: scale(1); } }
      .lms-correct { animation: lmsCorrect .55s ease both; }
      @keyframes lmsCorrect { 0% { box-shadow: 0 0 0 0 rgba(16,185,129,.45); } 100% { box-shadow: 0 0 0 12px rgba(16,185,129,0); } }
      .lms-wrong { animation: lmsWrong .28s ease both; }
      @keyframes lmsWrong { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
      .lms-shimmer { background: linear-gradient(90deg, rgba(148,163,184,.10) 25%, rgba(148,163,184,.22) 50%, rgba(148,163,184,.10) 75%); background-size: 800px 100%; animation: lmsShimmer 1.4s infinite linear; }
      @keyframes lmsShimmer { from { background-position: -400px 0; } to { background-position: 400px 0; } }
      .lms-podium { animation: lmsPodium .55s cubic-bezier(.22,1,.36,1) both; animation-delay: calc(var(--lms-i, 0) * 90ms); }
      @keyframes lmsPodium { from { opacity:0; transform: translateY(22px); } to { opacity:1; transform:none; } }
      .lms-particle { position:absolute; left:50%; top:50%; width:7px; height:7px; border-radius:9999px; pointer-events:none; animation: lmsParticle .75s ease-out both; animation-delay: calc(var(--lms-i, 0) * 14ms); }
      @keyframes lmsParticle { 0% { opacity:1; transform: translate(-50%,-50%) rotate(var(--lms-a)) translateY(0) scale(1); } 100% { opacity:0; transform: translate(-50%,-50%) rotate(var(--lms-a)) translateY(-58px) scale(.3); } }
      .lms-md { line-height: 1.72; }
      .lms-md h1,.lms-md h2,.lms-md h3 { font-weight: 800; letter-spacing: -.02em; margin: 1.15em 0 .45em; }
      .lms-md h1 { font-size: 1.45rem; } .lms-md h2 { font-size: 1.22rem; } .lms-md h3 { font-size: 1.05rem; }
      .lms-md p { margin: .65em 0; } .lms-md ul,.lms-md ol { margin: .65em 0; padding-left: 1.25rem; }
      .lms-md ul { list-style: disc; } .lms-md ol { list-style: decimal; }
      .lms-md code { font-family: var(--font-mono); font-size: .88em; padding: .08em .35em; border-radius: 6px; background: color-mix(in srgb, var(--lms-ink) 8%, transparent); }
      .lms-md pre { padding: 12px; border-radius: 12px; overflow:auto; background: #0f172a; color: #e2e8f0; margin: .8em 0; }
      .lms-md pre code { background: transparent; padding: 0; color: inherit; }
      .lms-md blockquote { border-left: 3px solid var(--lms-accent); padding-left: 12px; opacity:.85; margin:.8em 0; }
      .lms-md a { color: var(--lms-accent); text-decoration: underline; }
      .lms-md table { width: 100%; border-collapse: collapse; font-size: 12px; margin:.8em 0; }
      .lms-md th,.lms-md td { border:1px solid var(--lms-line); padding:6px 8px; text-align:left; }
      .lms-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
      .lms-scroll::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--lms-ink) 18%, transparent); border-radius: 99px; }
      .lms-tab-active { background: var(--lms-surface-solid); color: var(--lms-ink); box-shadow: 0 4px 14px rgba(24,27,56,.10); }
      @media (prefers-reduced-motion: reduce) {
        .lms-shell *, .lms-shell *::before, .lms-shell *::after {
          animation: none !important; transition: none !important; scroll-behavior: auto !important;
        }
      }
    `}</style>
  );
}

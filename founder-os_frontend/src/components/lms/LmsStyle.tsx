"use client";

// LmsStyle.tsx — minimal scoped typography + motion for the compact LMS.
// Reuses the normal CRM surfaces; no outer shell, no ambient animation.
import React from 'react';

export default function LmsStyle() {
  return (
    <style>{`
      .lms-md { line-height: 1.7; font-size: 14px; }
      .lms-md h1,.lms-md h2,.lms-md h3 { font-weight: 800; letter-spacing: -.015em; margin: .9em 0 .35em; }
      .lms-md h1 { font-size: 1.3rem; } .lms-md h2 { font-size: 1.15rem; } .lms-md h3 { font-size: 1.02rem; }
      .lms-md p { margin: .5em 0; } .lms-md ul,.lms-md ol { margin: .5em 0; padding-left: 1.2rem; }
      .lms-md ul { list-style: disc; } .lms-md ol { list-style: decimal; }
      .lms-md code { font-family: var(--font-mono); font-size: .88em; padding: .06em .3em; border-radius: 5px; background: var(--bg-input); }
      .lms-md pre { padding: 12px; border-radius: 10px; overflow:auto; background: #0f172a; color: #e2e8f0; margin: .7em 0; font-size: 12.5px; }
      .lms-md pre code { background: transparent; padding: 0; color: inherit; }
      .lms-md blockquote { border-left: 2px solid var(--color-brand-indigo); padding-left: 10px; opacity:.85; margin:.6em 0; }
      .lms-md a { color: var(--color-brand-indigo); text-decoration: underline; }
      .lms-md table { width: 100%; border-collapse: collapse; font-size: 13px; margin:.7em 0; }
      .lms-md th,.lms-md td { border:1px solid var(--border-card); padding:5px 7px; text-align:left; }
      .lms-fade { animation: lmsFade .14s ease both; }
      .lms-stage { animation: lmsStage .16s ease both; }
      @keyframes lmsFade { from { opacity:0; } to { opacity:1; } }
      @keyframes lmsStage { from { opacity:.5; transform: translateX(6px); } to { opacity:1; transform:none; } }
      .lms-bar { transition: width .3s ease; }
      .lms-correct { animation: lmsCorrect .3s ease both; }
      @keyframes lmsCorrect { 0% { box-shadow: 0 0 0 0 rgba(16,185,129,.32); } 100% { box-shadow: 0 0 0 5px rgba(16,185,129,0); } }
      .lms-ring { transition: stroke-dashoffset .5s ease; }
      .lms-shimmer { background: linear-gradient(90deg, rgba(148,163,184,.10) 25%, rgba(148,163,184,.22) 50%, rgba(148,163,184,.10) 75%); background-size: 800px 100%; animation: lmsShimmer 1.4s infinite linear; }
      @keyframes lmsShimmer { from { background-position: -400px 0; } to { background-position: 400px 0; } }
      .lms-scroll { scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--border-card) transparent; }
      .lms-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
      .lms-scroll::-webkit-scrollbar-track { background: transparent; }
      .lms-scroll::-webkit-scrollbar-thumb { background: var(--border-card); border-radius: 99px; border: 2px solid transparent; background-clip: content-box; }
      .lms-scroll::-webkit-scrollbar-thumb:hover { background: var(--text-tertiary); background-clip: content-box; }
      @media (min-width: 1024px) {
        .lms-sidebar-pane, .lms-reader-pane {
          position: sticky;
          top: calc(var(--lms-sticky-top, 0px) + var(--lms-header-h, 96px) + 4px);
          height: calc(100dvh - var(--lms-sticky-top, 0px) - var(--lms-header-h, 96px) - 12px);
          overflow-y: scroll;
          overscroll-behavior: contain;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .lms-fade, .lms-stage, .lms-correct, .lms-shimmer, .lms-bar, .lms-ring { animation: none !important; transition: none !important; }
      }
    `}</style>
  );
}

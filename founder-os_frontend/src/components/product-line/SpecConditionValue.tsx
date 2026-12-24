"use client";

// SpecConditionValue.tsx — the value box for ONE condition, shaped by the
// trigger's type and the chosen operator:
//   numbers  → compare (more than / at least / less than / at most / between)
//              or a value LIST (is one of 8, 100);
//   text     → free text, with contains / starts with;
//   choice   → pick from the field's own choices (is / includes);
//   yes-no   → true / false.
// Split out of SpecConditionBuilder (2026-12-15) so that file stays readable.
import React from "react";
import { field } from "../product-line-dashboard/helpers";
import type { ConditionOp, SpecCondition, SpecType } from "@/product-line/types";

export const OPS_BY_TYPE: Record<SpecType, ConditionOp[]> = {
  string: ["eq", "neq", "in", "notin", "contains", "startswith", "notempty", "empty"],
  number: ["eq", "neq", "in", "notin", "gt", "gte", "lt", "lte", "between", "notempty", "empty"],
  integer: ["eq", "neq", "in", "notin", "gt", "gte", "lt", "lte", "between", "notempty", "empty"],
  boolean: ["eq", "neq", "notempty", "empty"],
  array: ["has", "hasany", "notempty", "empty"],
};

export const OP_LABEL: Record<ConditionOp, string> = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  notin: "is not one of",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  between: "is between",
  contains: "contains",
  startswith: "starts with",
  has: "choice includes",
  hasany: "choice includes any of",
  notempty: "is answered",
  empty: "is not answered",
};

export const opsForType = (type: SpecType): ConditionOp[] => OPS_BY_TYPE[type] ?? OPS_BY_TYPE.string;

const isNumeric = (type: SpecType) => type === "number" || type === "integer";
const MULTI: ConditionOp[] = ["in", "notin", "hasany"];
const NUMERIC_SINGLE: ConditionOp[] = ["gt", "gte", "lt", "lte"];

/** A fresh rule for a given trigger + operator (keeps valid defaults). */
export function ruleValueFor(op: ConditionOp, type: SpecType, choices: string[], previous: Partial<SpecCondition> = {}): Partial<SpecCondition> {
  if (op === "notempty" || op === "empty") return {};
  if (op === "between") {
    const [a, b] = previous.whenValues ?? [];
    return { whenValues: [a ?? choices[0] ?? "", b ?? choices[1] ?? choices[0] ?? ""] };
  }
  if (MULTI.includes(op)) {
    const list = previous.whenValues?.length ? previous.whenValues : choices.slice(0, 1);
    return { whenValues: list.length ? list : [""] };
  }
  if (NUMERIC_SINGLE.includes(op)) return { whenValue: previous.whenValue ?? "" };
  if (isNumeric(type)) return { whenValue: previous.whenValue ?? choices[0] ?? "" };
  return { whenValue: previous.whenValue ?? choices[0] ?? "" };
}

interface Props {
  type: SpecType;
  op: ConditionOp;
  choices: string[];
  whenValue?: string;
  whenValues?: string[];
  onChange: (patch: Partial<SpecCondition>) => void;
}

export function SpecConditionValue({ type, op, choices, whenValue, whenValues, onChange }: Props) {
  if (op === "notempty" || op === "empty") return null;
  const picked = whenValues ?? [];

  // Numbers with a choice list (e.g. hole_count 1/2/4, thickness 6/8/10).
  if (MULTI.includes(op) && choices.length) {
    return (
      <div className="flex flex-wrap gap-1">
        {choices.map((v) => {
          const on = picked.includes(v);
          return (
            <button
              key={v}
              type="button"
              onClick={() =>
                onChange({ whenValues: on ? picked.filter((x) => x !== v) : [...picked, v] })
              }
              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                on
                  ? "border-brand-indigo bg-brand-indigo/10 text-brand-indigo"
                  : "border-[var(--border-card)] text-[var(--text-tertiary)]"
              }`}
            >
              {v}
            </button>
          );
        })}
      </div>
    );
  }

  if (op === "between") {
    return (
      <div className="flex items-center gap-2">
        <input
          className={field}
          inputMode="decimal"
          value={picked[0] ?? ""}
          placeholder="from"
          onChange={(e) => onChange({ whenValues: [e.target.value, picked[1] ?? ""] })}
        />
        <span className="text-[11px] text-[var(--text-tertiary)]">and</span>
        <input
          className={field}
          inputMode="decimal"
          value={picked[1] ?? ""}
          placeholder="to"
          onChange={(e) => onChange({ whenValues: [picked[0] ?? "", e.target.value] })}
        />
      </div>
    );
  }

  if (MULTI.includes(op)) {
    // No declared choices: a typed list (8, 100, 150). Uncontrolled so a
    // trailing comma while typing is preserved; each keystroke updates the
    // draft rule (the builder debounces + only saves when complete).
    return (
      <input
        key={`${op}:${type}`}
        className={field}
        defaultValue={picked.join(", ")}
        placeholder={isNumeric(type) ? "comma separated, e.g. 8, 100" : "comma separated values"}
        onChange={(e) => onChange({ whenValues: e.target.value.split(",").map((s) => s.trim()) })}
      />
    );
  }

  if (choices.length) {
    return (
      <select className={field} value={whenValue ?? ""} onChange={(e) => onChange({ whenValue: e.target.value })}>
        <option value="">— pick a value —</option>
        {choices.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    );
  }

  if (type === "boolean") {
    return (
      <select className={field} value={whenValue ?? ""} onChange={(e) => onChange({ whenValue: e.target.value })}>
        <option value="">— pick —</option>
        <option value="true">yes / true</option>
        <option value="false">no / false</option>
      </select>
    );
  }

  return (
    <input
      key={`${op}:${type}`}
      className={field}
      inputMode={NUMERIC_SINGLE.includes(op) || isNumeric(type) ? "decimal" : "text"}
      value={whenValue ?? ""}
      placeholder={
        NUMERIC_SINGLE.includes(op) ? "number"
          : op === "contains" || op === "startswith" ? "text to look for"
          : isNumeric(type) ? "number" : "value"
      }
      onChange={(e) => onChange({ whenValue: e.target.value })}
    />
  );
}
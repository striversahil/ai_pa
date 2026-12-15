"use client";

// SpecConditionBuilder.tsx — "when <another spec> is …, this field …".
//
// Founder decision 2026-12-15: a selected value decides whether ANOTHER spec is
// required, optional, active or inactive. Nothing is ever hidden, so the
// dashboard, the vendor-rate drawer and stock always show the same fields —
// only editability and requiredness change.
//
// The operator list is per trigger TYPE (see SpecConditionValue#opsForType):
// numbers compare or take value lists (8, 100), text matches substrings,
// and the multi-pick `array` type is presented as "choice".
// Rules live in `KypGuide.condition` next to the numeric bounds (which this
// never touches — the server merges them back).
import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { field, ghostBtn, iconBtn, label } from "../product-line-dashboard/helpers";
import { MAX_CONDITIONS_PER_SPEC } from "@/product-line/spec-conditions";
import { OP_LABEL, SpecConditionValue, opsForType, ruleValueFor } from "./SpecConditionValue";
import type { ConditionEffect, ConditionOp, SpecCondition, SpecType } from "@/product-line/types";
import type { GuideWrite } from "@/product-line/api";

export interface SpecOption {
  key: string;
  label: string;
  type: SpecType;
  choices: string[];
}

interface Props {
  currentKey: string;
  /** Every other spec of the product (the possible triggers). */
  triggers: SpecOption[];
  conditions: SpecCondition[];
  save: (body: GuideWrite) => void;
}

const EFFECT_LABEL: Record<ConditionEffect, string> = {
  required: "becomes required",
  optional: "becomes optional",
  active: "becomes active",
  inactive: "becomes inactive",
};

const EFFECTS: ConditionEffect[] = ["required", "optional", "active", "inactive"];

export function SpecConditionBuilder({ currentKey, triggers, conditions, save }: Props) {
  const commit = (next: SpecCondition[]) => save({ conditions: next });
  const replace = (index: number, patch: Partial<SpecCondition>) =>
    commit(conditions.map((c, i) => (i === index ? ({ ...c, ...patch } as SpecCondition) : c)));

  const addRule = () => {
    const trigger = triggers[0];
    const op = opsForType(trigger.type)[0];
    commit([
      ...conditions,
      { key: currentKey, whenKey: trigger.key, op, effect: "required", ...ruleValueFor(op, trigger.type, trigger.choices) } as SpecCondition,
    ]);
  };

  return (
    <div className="col-span-2 space-y-2 rounded-xl bg-[var(--bg-input)]/50 p-2">
      <div className="flex items-center gap-2">
        <span className={label}>Conditions (this field&apos;s state)</span>
        <button
          type="button"
          className={`${ghostBtn} ml-auto`}
          disabled={!triggers.length || conditions.length >= MAX_CONDITIONS_PER_SPEC}
          onClick={addRule}
        >
          <Plus size={13} /> Add condition
        </button>
      </div>

      {!triggers.length ? (
        <div className="text-[10px] text-[var(--text-tertiary)]">
          Add another spec to this product first — a condition reacts to it.
        </div>
      ) : null}

      {!conditions.length && triggers.length ? (
        <div className="text-[10px] text-[var(--text-tertiary)]">
          Always active; requiredness follows the spec&apos;s own setting.
        </div>
      ) : null}

      {conditions.map((c, index) => {
        const trigger = triggers.find((t) => t.key === c.whenKey) ?? triggers[0];
        const ops = opsForType(trigger?.type ?? "string");
        const op = ops.includes(c.op) ? c.op : ops[0];

        const changeTrigger = (key: string) => {
          const next = triggers.find((t) => t.key === key);
          const nextOp = opsForType(next?.type ?? "string")[0];
          replace(index, {
            whenKey: key,
            op: nextOp,
            whenValue: undefined,
            whenValues: undefined,
            ...ruleValueFor(nextOp, next?.type ?? "string", next?.choices ?? []),
          } as Partial<SpecCondition>);
        };
        const changeOp = (nextOp: ConditionOp) => {
          replace(index, {
            op: nextOp,
            whenValue: undefined,
            whenValues: undefined,
            ...ruleValueFor(nextOp, trigger?.type ?? "string", trigger?.choices ?? [], c),
          } as Partial<SpecCondition>);
        };

        return (
          <div key={index} className="space-y-2 rounded-lg border border-[var(--border-card)] p-2">
            <div className="grid grid-cols-2 gap-2">
              <select className={field} value={c.whenKey} onChange={(e) => changeTrigger(e.target.value)}>
                {triggers.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <select className={field} value={op} onChange={(e) => changeOp(e.target.value as ConditionOp)}>
                {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
              </select>
            </div>

            <SpecConditionValue
              type={trigger?.type ?? "string"}
              op={op}
              choices={trigger?.choices ?? []}
              whenValue={c.whenValue}
              whenValues={c.whenValues}
              onChange={(patch) => replace(index, patch)}
            />

            <div className="flex items-center gap-2">
              <select
                className={`${field} flex-1`}
                value={c.effect}
                onChange={(e) => replace(index, { effect: e.target.value as ConditionEffect })}
              >
                {EFFECTS.map((eff) => <option key={eff} value={eff}>{EFFECT_LABEL[eff]}</option>)}
              </select>
              <button
                type="button"
                className={iconBtn}
                title="Remove this condition"
                onClick={() => commit(conditions.filter((_, i) => i !== index))}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
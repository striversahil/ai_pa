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
import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { field, ghostBtn, iconBtn, label } from "../product-line-dashboard/helpers";
import { MAX_CONDITIONS_PER_SPEC, conditionRuleComplete } from "@/product-line/spec-conditions";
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

interface DraftRule {
  id: string;
  rule: SpecCondition;
}

let draftSeq = 0;
const nextDraftId = () => `c_${(draftSeq += 1)}`;

export function SpecConditionBuilder({ currentKey, triggers, conditions, save }: Props) {
  // The builder owns the editing draft. A partial rule is kept locally and
  // NEVER PATCHed (the server rejects/parses only complete rules); once every
  // rule is valid the draft is persisted after a short debounce.
  const [draft, setDraft] = useState<DraftRule[]>(() =>
    conditions.map((rule) => ({ id: nextDraftId(), rule })),
  );
  const lastSaved = useRef(JSON.stringify(conditions));
  const saveRef = useRef(save);
  saveRef.current = save;
  const currentKeyRef = useRef(currentKey);
  currentKeyRef.current = currentKey;

  useEffect(() => {
    const payload = draft.map((d) => d.rule);
    const serialized = JSON.stringify(payload);
    if (serialized === lastSaved.current) return;
    if (!payload.every((r) => conditionRuleComplete(r, currentKeyRef.current))) return;
    const timer = setTimeout(() => {
      lastSaved.current = serialized;
      saveRef.current({ conditions: payload });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft]);

  const replace = (index: number, patch: Partial<SpecCondition>) => {
    const clean = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    ) as Partial<SpecCondition>;
    setDraft((prev) =>
      prev.map((entry, i) => {
        if (i !== index) return entry;
        const rule = { ...entry.rule, ...clean } as SpecCondition;
        if ("whenValue" in clean) delete rule.whenValues;
        if ("whenValues" in clean) delete rule.whenValue;
        return { ...entry, rule };
      }),
    );
  };

  const addRule = () => {
    const trigger = triggers[0];
    if (!trigger) return;
    const op = opsForType(trigger.type)[0];
    setDraft((prev) => [
      ...prev,
      {
        id: nextDraftId(),
        rule: {
          key: currentKey,
          whenKey: trigger.key,
          op,
          effect: "required",
          ...ruleValueFor(op, trigger.type, trigger.choices),
        } as SpecCondition,
      },
    ]);
  };

  const removeRule = (index: number) => setDraft((prev) => prev.filter((_, i) => i !== index));

  return (
    <div className="col-span-2 space-y-2 rounded-xl bg-[var(--bg-input)]/50 p-2">
      <div className="flex items-center gap-2">
        <span className={label}>Conditions (this field&apos;s state)</span>
        <button
          type="button"
          className={`${ghostBtn} ml-auto`}
          disabled={!triggers.length || draft.length >= MAX_CONDITIONS_PER_SPEC}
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

      {!draft.length && triggers.length ? (
        <div className="text-[10px] text-[var(--text-tertiary)]">
          Always active; requiredness follows the spec&apos;s own setting.
        </div>
      ) : null}

      {draft.map((entry, index) => {
        const c = entry.rule;
        const trigger = triggers.find((t) => t.key === c.whenKey) ?? triggers[0];
        const ops = opsForType(trigger?.type ?? "string");
        const op = ops.includes(c.op) ? c.op : ops[0];
        const complete = conditionRuleComplete({ ...c, op }, currentKey);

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
          <div key={entry.id} className="space-y-2 rounded-lg border border-[var(--border-card)] p-2">
            <div className="grid grid-cols-2 gap-2">
              <select className={field} value={c.whenKey} onChange={(e) => changeTrigger(e.target.value)}>
                {triggers.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <select className={field} value={op} onChange={(e) => changeOp(e.target.value as ConditionOp)}>
                {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
              </select>
            </div>

            <SpecConditionValue
              key={`${entry.id}:${c.whenKey}:${op}:${trigger?.type ?? "string"}`}
              type={trigger?.type ?? "string"}
              op={op}
              choices={trigger?.choices ?? []}
              whenValue={c.whenValue}
              whenValues={c.whenValues}
              onChange={(patch) => replace(index, patch)}
            />
            {!complete ? (
              <div className="text-[10px] font-semibold text-[var(--color-warning)]">
                Fill the trigger value to save this condition.
              </div>
            ) : null}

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
                onClick={() => removeRule(index)}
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
"use client";

// ProductAttachments.tsx — Product Line wrapper around the shared attachment
// library (also used by Digital Marketing's Product Database tab). Owns the
// optional type-spec selector and the Product Line API/hook wiring.
import React, { useMemo, useState } from "react";
import { field, label } from "../product-line-dashboard/helpers";
import { productLineApi } from "@/product-line/api";
import { useProductAttachments } from "@/product-line/hooks";
import { enumList } from "@/product-line/spec-format";
import type { ProductMutations } from "@/product-line/hooks";
import type { GuideRow, KypProduct } from "@/product-line/types";
import { AttachmentLibrary } from "@/components/attachments/AttachmentLibrary";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");

interface Props {
  product: KypProduct;
  guide: GuideRow[];
  /** Catalogue writers may manage media even on a concluded product. */
  canEdit: boolean;
  /** The type-spec setting is part of the product definition (concluded lock). */
  canEditDefinition: boolean;
  mut: ProductMutations;
  onChanged: () => void;
}

export function ProductAttachments({ product, guide, canEdit, canEditDefinition, mut, onChanged }: Props) {
  const { attachments, loading, refresh } = useProductAttachments(product.id);
  const [err, setErr] = useState<string | null>(null);

  const choiceSpecs = useMemo(
    () => guide.filter((g) => enumList(g.enumJson).length > 0 || (product.props[g.attrKey]?.enum?.length ?? 0) > 0)
      .sort((a, b) => a.sortOrder - b.sortOrder),
    [guide, product.props],
  );
  const typeChoices = useMemo(() => {
    const typeGuide = guide.find((g) => g.attrKey === product.typeSpecKey);
    if (!typeGuide) return [];
    const stored = enumList(typeGuide.enumJson);
    return stored.length ? stored : (product.props[typeGuide.attrKey]?.enum ?? []);
  }, [guide, product.props, product.typeSpecKey]);

  const changeTypeSpec = async (value: string) => {
    setErr(null);
    try {
      await mut.saveProduct(product.id, { typeSpecKey: value });
      onChanged();
    } catch (e) { setErr(errMsg(e)); }
  };

  return (
    <div className="space-y-3 border-t border-[var(--border-card)] pt-3">
      <div>
        <span className={label}>Type spec for attachments — optional</span>
        <select
          className={field}
          value={product.typeSpecKey ?? ""}
          disabled={!canEditDefinition}
          onChange={(e) => { void changeTypeSpec(e.target.value); }}
        >
          <option value="">None — General attachments only</option>
          {choiceSpecs.map((g) => (
            <option key={g.attrKey} value={g.attrKey}>
              {g.question} ({g.attrKey})
            </option>
          ))}
        </select>
        <p className="mt-1 text-[10px] text-[var(--text-tertiary)]">
          Pick a choice spec (for example Coupling Type) to keep separate media per type value.
        </p>
      </div>

      {err ? <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}

      <AttachmentLibrary
        attachments={attachments}
        loading={loading}
        typeSpecKey={product.typeSpecKey ?? ""}
        typeChoices={typeChoices}
        canEdit={canEdit}
        onUpload={async (files, scope) => {
          try {
            for (const file of files) {
              const form = new FormData();
              form.append("file", file);
              if (scope.specKey) {
                form.append("specKey", scope.specKey);
                form.append("specValue", scope.specValue);
              }
              if (scope.role) form.append("role", scope.role);
              if (scope.roleLabel) form.append("roleLabel", scope.roleLabel);
              await productLineApi.uploadAttachment(product.id, form);
            }
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onAddLink={async (input) => {
          try {
            await productLineApi.addAttachmentLink(product.id, {
              url: input.url,
              title: input.title,
              ...(input.specKey ? { specKey: input.specKey, specValue: input.specValue ?? "" } : {}),
              ...(input.role ? { role: input.role } : {}),
              ...(input.roleLabel ? { roleLabel: input.roleLabel } : {}),
            });
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onDelete={async (att) => {
          try {
            await productLineApi.deleteAttachment(att.id);
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
        onRoleChange={async (att, role, roleLabel) => {
          try {
            await productLineApi.updateAttachmentRole(att.id, role, roleLabel);
            refresh();
            onChanged();
          } catch (e) { throw new Error(errMsg(e)); }
        }}
      />
    </div>
  );
}

"use client";

// SpecFields.tsx — the stock item form's spec inputs.
//
// The rendering, the nesting and the conditional gates live in ONE shared
// component (`product-line/SpecFieldGrid.tsx`) that the Product Line rate
// drawer uses too — stock must never fork the spec contract. This file keeps
// the stock-facing names so existing call sites do not change.
import React from "react";
import {
  SpecFieldGrid,
  seedSpecValues,
  specDocFrom,
  type SpecDraft,
  type SpecProduct,
} from "@/components/product-line/SpecFieldGrid";
import type { CatalogProduct } from "@/stock/types";

export type { SpecDraft };

/** Defaults the catalogue declares, as input strings (arrays comma-joined). */
export function seedSpecs(product: CatalogProduct | null | undefined): SpecDraft {
  return seedSpecValues(product as SpecProduct | null | undefined);
}

/** Form strings → the JSON object the API stores (blank answers dropped). */
export function specsToValues(product: CatalogProduct | null | undefined, draft: SpecDraft): Record<string, unknown> {
  return specDocFrom(product as SpecProduct | null | undefined, draft);
}

export function SpecFields({
  product, values, onChange, disabled = false,
}: {
  product: CatalogProduct | null;
  values: SpecDraft;
  onChange: (next: SpecDraft) => void;
  disabled?: boolean;
}) {
  return (
    <SpecFieldGrid
      product={product as SpecProduct | null}
      values={values}
      onChange={(key, value) => onChange({ ...values, [key]: value })}
      disabled={disabled}
      title="Specs"
    />
  );
}
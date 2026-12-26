"use client";

// ExpenseReview — the Sales Controller's field expense review queue.
// Wraps the shared day-wise FieldExpenseDays monitor with a region selector
// (same region scoping as pairing: sales head sees every region, a team lead
// sees their own).
import { useEffect, useState } from "react";
import type { SalesRegionsData } from "@/sales/regions";
import FieldExpenseDays from "./FieldExpenseDays";

export default function ExpenseReview({ regions }: { regions: SalesRegionsData }) {
  const active = regions.regions.filter((r) => r.active);
  const [region, setRegion] = useState(active[0]?.code ?? "");

  useEffect(() => {
    if (!region && active[0]) setRegion(active[0].code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region]);

  return (
    <FieldExpenseDays
      region={region}
      regions={regions.regions}
      onRegionChange={setRegion}
      title="Field expense review"
      defaultStatus="pending"
    />
  );
}

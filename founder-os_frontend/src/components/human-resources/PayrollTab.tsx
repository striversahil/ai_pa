"use client";

// Payroll is INACTIVE (founder decision 2026-12-19). Salary is hidden from the
// employee master and every payroll/salary endpoint answers 409 while inactive.
// The salary tables and payroll code stay in place for a later reactivation.
import React from "react";

export default function PayrollTab() {
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-950">
        <span className="inline-flex items-center rounded-full bg-zinc-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
          Inactive
        </span>
        <h3 className="mt-3 text-lg font-extrabold">Payroll is inactive</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">
          Salary structures and payroll runs are turned off for now. Salary details are hidden from the Employee master,
          and payroll actions are disabled until it is reactivated.
        </p>
      </div>
    </div>
  );
}

// shared/dispatch-config.ts — the nested "Transport & Delivery" catalog
// captured when a quotation is accepted and shown on the CRM dispatch floor.
//
// MIRROR: founder-os_frontend/src/core-quote/dispatch-config.ts.
// Same names, same values, same labels and remarks placeholders; guard
// `crm-transport-delivery` pins the two catalogs together.

export interface DispatchMethodOption {
  label: string;
  value: string;
  remarksPlaceholder: string;
}

export interface DispatchCategoryOption {
  label: string;
  value: string;
  children: DispatchMethodOption[];
}

export const DISPATCH_CATEGORIES: DispatchCategoryOption[] = [
  {
    label: 'Transport',
    value: 'transport',
    children: [
      {
        label: 'Godown Delivery',
        value: 'godown_delivery',
        remarksPlaceholder: 'Transport name, destination godown, LR number and other instructions.',
      },
      {
        label: 'Door Delivery',
        value: 'door_delivery',
        remarksPlaceholder: 'Complete delivery address, contact person, unloading instructions and other details.',
      },
    ],
  },
  {
    label: 'Passenger Transport',
    value: 'passenger_transport',
    children: [
      {
        label: 'Bus Parcel',
        value: 'bus_parcel',
        remarksPlaceholder: 'Bus operator, bus stand, route, parcel contact details and other instructions.',
      },
    ],
  },
  {
    label: 'Railway',
    value: 'railway',
    children: [
      {
        label: 'Railway Parcel',
        value: 'railway_parcel',
        remarksPlaceholder: 'Railway station, parcel booking details and receiving contact.',
      },
    ],
  },
  {
    label: 'Logistics',
    value: 'logistics',
    children: [
      {
        label: 'Porter / Cargo Service',
        value: 'porter_cargo',
        remarksPlaceholder: 'Porter name, pickup/drop location and contact details.',
      },
    ],
  },
  {
    label: 'Customer Collection',
    value: 'customer_collection',
    children: [
      {
        label: 'Self Pickup',
        value: 'self_pickup',
        remarksPlaceholder: 'Pickup person, vehicle number and expected pickup date.',
      },
    ],
  },
  {
    label: 'Courier',
    value: 'courier',
    children: [
      {
        label: 'Courier Delivery',
        value: 'courier_delivery',
        remarksPlaceholder: 'Courier preference, account details and delivery instructions.',
      },
    ],
  },
  {
    label: 'Local Delivery',
    value: 'local_delivery',
    children: [
      {
        label: 'Delivery by BUI',
        value: 'bui_delivery',
        remarksPlaceholder: 'Delivery address, contact person and preferred delivery date.',
      },
    ],
  },
  {
    label: 'Previous Arrangement',
    value: 'previous_arrangement',
    children: [
      {
        label: 'As per Last Supply',
        value: 'as_per_last_supply',
        remarksPlaceholder: 'Previous transport reference or any changes from the last supply.',
      },
    ],
  },
];

export const DISPATCH_REMARKS_PLACEHOLDER = 'Add any additional transport or delivery instructions for the dispatch team.';
export const DISPATCH_REMARKS_MAX = 1000;

export function dispatchCategoryOption(value: unknown): DispatchCategoryOption | undefined {
  const v = String(value ?? '').trim();
  if (!v) return undefined;
  return DISPATCH_CATEGORIES.find((c) => c.value === v);
}

export function dispatchMethodOption(category: unknown, method: unknown): DispatchMethodOption | undefined {
  const c = dispatchCategoryOption(category);
  const m = String(method ?? '').trim();
  if (!c || !m) return undefined;
  return c.children.find((child) => child.value === m);
}

/** Resolve a category + child pair; null when either is missing or mismatched. */
export function resolveDispatchSelection(
  category: unknown,
  method: unknown,
): { category: string; method: string; categoryLabel: string; methodLabel: string } | null {
  const c = dispatchCategoryOption(category);
  const m = dispatchMethodOption(category, method);
  if (!c || !m) return null;
  return { category: c.value, method: m.value, categoryLabel: c.label, methodLabel: m.label };
}

const humanize = (v: unknown): string =>
  String(v ?? '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

export function dispatchCategoryLabel(value: unknown): string {
  const c = dispatchCategoryOption(value);
  return c ? c.label : humanize(value);
}

export function dispatchMethodLabel(category: unknown, method: unknown): string {
  const m = dispatchMethodOption(category, method);
  if (m) return m.label;
  // The category may be missing on legacy rows: still find a unique child.
  const v = String(method ?? '').trim();
  if (v) {
    for (const c of DISPATCH_CATEGORIES) {
      const hit = c.children.find((child) => child.value === v);
      if (hit) return hit.label;
    }
  }
  return humanize(method);
}

export function dispatchRemarksPlaceholder(category: unknown, method: unknown): string {
  return dispatchMethodOption(category, method)?.remarksPlaceholder || DISPATCH_REMARKS_PLACEHOLDER;
}

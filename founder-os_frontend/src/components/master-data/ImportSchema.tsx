"use client";

// ImportSchema — the Customer Master import contract, shown INSIDE the
// "Import customer master" modal so operators never have to ask which JSON
// shape the import accepts. Keep the spellings in step with
// founder-os_backend/src/modules/master-data/import-parse.ts.

const TOP_LEVEL_SHAPES = [
  {
    label: "Extract (master_data.json)",
    code: '{ "summary": [ { "Region": "R1", "Zone": "North", "Coverage": "…", "Sales Person": "…", "Allotted Name": "…" } ], "regions": { "R1": [ { …customer… } ] } }',
  },
  {
    label: "Flat export or list",
    code: '{ "customers": [ { …customer… } ] } — also a bare array [ … ] or a single customer object { … }',
  },
];

const SCHEMA_GROUPS: Array<{
  title: string;
  rows: Array<{ field: string; keys: string; type: string }>;
}> = [
  {
    title: "Required per customer row",
    rows: [
      {
        field: "Customer ID",
        keys: "Customer ID (Zoho) · zohoCustomerId · id · Customer Id · Customer ID",
        type: "string — upsert key; a matching ID overwrites, a new ID inserts",
      },
      {
        field: "Display name",
        keys: "Display Name · displayName · company-name · Company Name · Company · companyName · name",
        type: "string — rows missing an ID or a name are skipped",
      },
    ],
  },
  {
    title: "Identity",
    rows: [
      {
        field: "Status",
        keys: "Status · status",
        type: "Active | Inactive (empty defaults to Active)",
      },
      {
        field: "Customer Types",
        keys: "Customer Types · customerTypes · Customer Type · customer-type · customerType · Client Types · Client Type(s) · Client Type",
        type: "string or string[] — comma/plus separated; the first type is primary",
      },
    ],
  },
  {
    title: "Contact",
    rows: [
      {
        field: "Contact Person",
        keys: "Contact Person · Contact · Contact Name · Primary Contact · contactPerson · primary_contact.name",
        type: "string",
      },
      {
        field: "Designation",
        keys: "Designation · Contact Designation · Title · designation · primary_contact.designation",
        type: "string",
      },
      {
        field: "Phones",
        keys: "Valid Phones / Mobiles · Phones · Phone · Phone Numbers · Phone Number · Mobile · Mobiles · Mobile Number · Contact Number · WhatsApp · phones · phone · primary_contact.phone(s)",
        type: "string[] or separated text; numbers are accepted and normalised",
      },
      {
        field: "Emails",
        keys: "valid_emails · Valid Emails · Emails · Email · Email Address · E-mail · email · emails · primary_contact.email(s)",
        type: "string[] or separated text; validated and lower-cased",
      },
      {
        field: "GSTIN",
        keys: "GSTIN · GSTIN/UIN · GST No · GST Number · GSTIN No · GST · gstin",
        type: "15-character alphanumeric (invalid values become blank)",
      },
      {
        field: "Additional Contacts",
        keys: "secondary_contact · Additional Contact Persons · Additional Contacts · Contact Persons · Contacts · additionalContacts",
        type: 'array of { Name, Designation, Phone(s), Mobile, Email } or readable "Name — Designation: phone | …"',
      },
    ],
  },
  {
    title: "Location",
    rows: [
      {
        field: "Country",
        keys: "Country · Country Name · country · countryName",
        type: "string",
      },
      {
        field: "State",
        keys: "State · state · State / Province · State/Province · location.state",
        type: "string",
      },
      {
        field: "District",
        keys: "District · district (else City keys resolve through the route map: City (Zoho) · City · City Name · Town · city)",
        type: "string — route-synced district",
      },
      {
        field: "Pincode",
        keys: "Pincode · Pin Code · PIN · Postal Code · Zip · ZIP · pincode · location.pincode",
        type: "string",
      },
      {
        field: "Zone / Sub-Area",
        keys: "Zone · zone / Sub-Area · Sub-area · Sub Area · subArea",
        type: "string",
      },
      {
        field: "Latitude / Longitude",
        keys: "lattitude · latitude · Latitude · lat / longitute · longitude · Longitude · lng · long · location.lattitude · location.longitute",
        type: "string or number",
      },
      {
        field: "Region",
        keys: "derived on the server from district / state",
        type: "R1–R4; any Region value in the file is ignored",
      },
    ],
  },
  {
    title: "Addresses",
    rows: [
      {
        field: "Billing Address",
        keys: "Billing Address · billingAddress · addresses.billing",
        type: "text",
      },
      {
        field: "Shipping Address",
        keys: "Shipping Address · Dispatch Address · shippingAddress · addresses.shipping · addresses.dispatch",
        type: "text",
      },
      {
        field: "Office Address",
        keys: "Office Address · officeAddress · addresses.office",
        type: "text",
      },
      {
        field: "Factory Address",
        keys: "Factory Address · factoryAddress · addresses.factory",
        type: "text",
      },
    ],
  },
  {
    title: "Units / locations (multi-location clients)",
    rows: [
      {
        field: "Units",
        keys: "Units · units · Customer Units · customerUnits",
        type: "array — absent key leaves stored units untouched; present array upserts each unit, never deletes omitted units",
      },
      {
        field: "Unit ID / Unit Name",
        keys: "Unit ID · unitId · id / Unit Name · unitName · name",
        type: "Unit ID matches an existing unit (must belong to this client); otherwise matched by case-insensitive Unit Name; a new name inserts",
      },
      {
        field: "Unit geography",
        keys: "Country · State · District · Pincode · Latitude · Longitude",
        type: "REQUIRED per unit — unit-owned location + derived region; there is NO company fallback region once a client has units",
      },
      {
        field: "Overrides",
        keys: "Overrides { contactPerson, designation, phones, emails, secondaryContacts, gstin, notes, shippingAddress, billingAddress, officeAddress, factoryAddress, extra } (flat aliases also accepted)",
        type: "only overridden keys are exported; absent key keeps existing override, null clears override back to company default, \"\"/[]/{} sets an explicit blank override",
      },
    ],
  },
  {
    title: "Notes, extra fields & counters",
    rows: [
      {
        field: "Notes",
        keys: "Notes · notes · Product / Requirement",
        type: "text",
      },
      {
        field: "Additional information",
        keys: "Additional information · Additional Information · additionalInformation · extraJson · extra",
        type: "object or JSON string — validated against the client-type schema",
      },
      {
        field: "Owner / Pipeline Stage",
        keys: "Owner · owner / Pipeline Stage · pipelineStage",
        type: "string",
      },
      {
        field: "Counters & dates",
        keys: "# Estimates · estimateCount · Last Estimate Date · lastEstimateDate · # Sales Orders · salesOrderCount · Last Sales Order Date · lastSalesOrderDate",
        type: "number / YYYY-MM-DD or ISO date",
      },
      {
        field: "Duplicate fields",
        keys: "Duplicate Group · duplicateGroup · Duplicate Confidence · duplicateConfidence · Suggested Action · suggestedAction",
        type: "string",
      },
    ],
  },
];

const IMPORT_RULES = [
  "Matching Customer ID updates the existing client; a new ID inserts a new client. Clients missing from the file are never deleted.",
  "A field key absent from a row keeps its stored value. A key present in the row overwrites it — even when blank or an empty list (e.g. \"Notes\": \"\" clears notes, \"Emails\": [] clears emails).",
  "Region is always re-derived from the effective District / State / Pincode; a Region value in the file is ignored. Blank geography keys can clear the stored geography and make the client Unmapped.",
  "Rows missing a valid Customer ID or a name are skipped. Matching is only by Customer ID, never by company name.",
  "Units: omit the Units key to keep stored units. Inside a unit, an absent override key keeps its stored override, null clears it back to inherit, and \"\"/[]/{} sets an explicit blank override. Units missing from the file are never deleted.",
  "Business history, call logs and outstanding receivables are never touched by an import.",
];

const SAMPLE_JSON = `{
  "customers": [
    {
      "Customer ID (Zoho)": "1584229000000265622",
      "Company Name": "Shaktiman Rice & Flour Mill Pvt Ltd",
      "Customer Types": "Flour Mill",
      "Status": "Active",
      "Contact Person": "Mr. Suresh Gupta",
      "Designation": "Owner",
      "Phones": ["+919839098565"],
      "Emails": ["accounts@example.com"],
      "GSTIN": "09AADCM5201F1ZU",
      "Country": "India",
      "State": "Uttar Pradesh",
      "District": "Fatehpur",
      "Pincode": "212601",
      "Zone": "North",
      "Billing Address": "Fatehpur, Uttar Pradesh",
      "Shipping Address": "Fatehpur, Uttar Pradesh",
      "Additional Contact Persons": [
        { "Name": "Bahadur Singh", "Designation": "Miller", "Phone": "+918604381882" }
      ],
      "Notes": "Key account",
      "Additional information": {},
      "Units": [
        {
          "Unit ID": "unit_hyderabad_01",
          "Unit Name": "Hyderabad Plant",
          "Country": "India",
          "State": "Telangana",
          "District": "Hyderabad",
          "Pincode": "500001",
          "Latitude": "17.3850",
          "Longitude": "78.4867",
          "Overrides": {
            "contactPerson": "Asha Rao",
            "phones": ["+919876543210"],
            "shippingAddress": "Hyderabad Plant, Telangana"
          }
        }
      ]
    }
  ]
}`;

export default function ImportSchema() {
  return (
    <details className="group rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--surface-soft)]">
      <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-2 px-3 py-2.5 text-label font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
        <span>
          Import JSON schema &amp; update rules
          <span className="ml-2 text-[11px] font-normal text-[var(--text-secondary)]">
            .json only · every row needs an ID and a name
          </span>
        </span>
        <span className="text-[11px] font-normal text-[var(--text-secondary)] group-open:hidden">Show</span>
        <span className="hidden text-[11px] font-normal text-[var(--text-secondary)] group-open:inline">Hide</span>
      </summary>
      <div className="space-y-3 border-t border-[var(--border-card)] px-3 py-3">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
            How re-import affects existing clients
          </p>
          <ul className="list-disc space-y-1 pl-4 text-[11px] text-[var(--text-secondary)]">
            {IMPORT_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
            Accepted top-level shapes
          </p>
          {TOP_LEVEL_SHAPES.map((shape) => (
            <div key={shape.label} className="text-[11px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">{shape.label}:</span>{" "}
              <code className="break-words font-mono text-[10px]">{shape.code}</code>
            </div>
          ))}
        </div>

        <div className="max-h-64 overflow-auto rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--surface-sunken)]">
          <table className="w-full min-w-[560px] border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-[var(--surface-soft)] text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
              <tr>
                <th className="px-2.5 py-1.5 font-semibold">Field</th>
                <th className="px-2.5 py-1.5 font-semibold">Accepted JSON keys</th>
                <th className="px-2.5 py-1.5 font-semibold">Type / rule</th>
              </tr>
            </thead>
            <tbody>
              {SCHEMA_GROUPS.map((group) => (
                <SchemaGroup key={group.title} group={group} />
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
            Minimal sample
          </p>
          <pre className="max-h-48 overflow-auto rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--surface-sunken)] p-2.5 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
            {SAMPLE_JSON}
          </pre>
        </div>
      </div>
    </details>
  );
}

function SchemaGroup({
  group,
}: {
  group: { title: string; rows: Array<{ field: string; keys: string; type: string }> };
}) {
  return (
    <>
      <tr>
        <td
          colSpan={3}
          className="border-y border-[var(--border-card)] bg-[var(--surface-soft)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]"
        >
          {group.title}
        </td>
      </tr>
      {group.rows.map((row) => (
        <tr key={row.field} className="border-b border-[var(--border-card)] last:border-b-0 align-top">
          <td className="px-2.5 py-1.5 font-semibold text-[var(--text-primary)]">{row.field}</td>
          <td className="px-2.5 py-1.5 font-mono text-[10px] text-[var(--text-secondary)]">{row.keys}</td>
          <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">{row.type}</td>
        </tr>
      ))}
    </>
  );
}

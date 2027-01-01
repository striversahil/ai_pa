// promotions.ts — preview/confirm orchestration around the pure builder.
//
// Preview and confirm MUST call buildPromotionPreview with the same options;
// otherwise a row the operator saw selected could be dropped (or a hidden
// overwrite could land). Confirmed drafts are immutable and a second confirm
// returns the stored result instead of writing twice.
import { getCustomerDetail, updateCustomer } from "../master-data/service";
import { listTypeSchemas } from "../master-data/type-bases";
import { assertNewCustomerAllowed, createCustomerFromDraft } from "../master-data/field-report-create";
import { buildPromotionPatch, buildPromotionPreview } from "./promote";
import { confirmDraftRow } from "./drafts";
import { getDraft } from "./store";
import type { MasterCustomerDetail } from "../master-data/types";
import type { FieldReportDraft, PromotionPreview } from "./types";

type Db = any;
type Actor = { id: string; name: string };

export type PromoteAction = "update" | "create";

export interface PromoteInput {
  action?: unknown; customerId?: unknown; selectedTargets?: unknown; allowFuzzy?: unknown;
}

export interface PromotionResult {
  draft: FieldReportDraft;
  preview: PromotionPreview & { action: PromoteAction };
  customerId: string;
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function selectedTargets(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (Array.isArray(raw)) return raw.map(text).filter(Boolean);
  return text(raw).split(",").map((row) => row.trim()).filter(Boolean);
}

function actionOf(draft: FieldReportDraft, raw: unknown): PromoteAction {
  const requested = text(raw);
  if (requested === "create" || requested === "update") return requested;
  return draft.match.masterId ? "update" : "create";
}

export async function previewPromotion(
  draft: FieldReportDraft, input: PromoteInput = {}, isManager = false,
): Promise<PromotionPreview & { action: PromoteAction }> {
  const action = actionOf(draft, input.action);
  const createNew = action === "create";
  let customer: MasterCustomerDetail | null = null;
  let customerId = "";
  if (createNew) {
    if (draft.match.masterId) {
      throw Object.assign(new Error("This report is matched to an existing customer — choose update"), { status: 409 });
    }
    if (!draft.clientType) throw Object.assign(new Error("The source has no client type"), { status: 400 });
    if (!draft.region) throw Object.assign(new Error("Choose the region before creating a customer"), { status: 400 });
    if (!text(draft.mapped.millName)) throw Object.assign(new Error("Mill / company name is required to create a customer"), { status: 400 });
    await assertNewCustomerAllowed(draft, draft.clientType, !!input.allowFuzzy);
  } else {
    const stored = text(draft.match.masterId);
    const requested = text(input.customerId);
    if (!stored) {
      throw Object.assign(new Error("Save the customer match before previewing an update"), { status: 409 });
    }
    if (requested && requested !== stored) {
      throw Object.assign(new Error("The requested customer is not the saved match — save the match first"), { status: 409 });
    }
    customerId = stored;
    const detail = await getCustomerDetail(customerId);
    if (!detail) throw Object.assign(new Error("The matched customer no longer exists"), { status: 404 });
    customer = detail;
  }
  const schemas = await listTypeSchemas();
  const preview = buildPromotionPreview(draft, customer, schemas, {
    createNew, selectedTargets: selectedTargets(input.selectedTargets),
    isManager, clientType: draft.clientType,
  });
  return { ...preview, action };
}

export async function confirmPromotion(
  db: Db, draft: FieldReportDraft, input: PromoteInput, actor: Actor,
  opts: { isManager: boolean; canCreate: boolean; canConfirm: boolean },
): Promise<PromotionResult> {
  if (draft.status === "confirmed") {
    const fresh = (await getDraft(db, draft.id)) ?? draft;
    return {
      draft: fresh,
      preview: {
        action: (fresh.customerAction || "update") as PromoteAction,
        customerId: fresh.confirmedCustomerId, customerName: fresh.match.masterName,
        createNew: fresh.customerAction === "create", changes: [], errors: [],
        selectedTargets: [], nextExtra: {},
      },
      customerId: fresh.confirmedCustomerId,
    };
  }
  if (draft.status === "discarded") {
    throw Object.assign(new Error("A discarded report cannot be confirmed"), { status: 409 });
  }
  const action = actionOf(draft, input.action);
  if (action === "create" && !opts.canCreate) {
    throw Object.assign(new Error("Only the sales-head / root can create a customer"), { status: 403 });
  }
  if (action === "update" && !opts.canConfirm) {
    throw Object.assign(new Error("You do not have Customer Master edit access"), { status: 403 });
  }
  const preview = await previewPromotion(draft, { ...input, action }, opts.isManager);
  if (preview.errors.length > 0) {
    throw Object.assign(new Error(preview.errors.join(" · ")), { status: 400 });
  }
  const built = buildPromotionPatch(preview);
  if (Object.keys(built.patch).length === 0) {
    throw Object.assign(new Error("Nothing selected to apply"), { status: 400 });
  }
  let customerId = "";
  if (action === "update") {
    customerId = preview.customerId;
    await updateCustomer(customerId, built.patch, actor, opts.isManager, "field-report-update");
  } else {
    customerId = await createCustomerFromDraft(draft, built.patch, draft.clientType, actor, opts.isManager);
  }
  const summary = preview.changes
    .filter((change) => change.selected && !change.blocked)
    .map((change) => ({
      target: change.target, label: change.label, before: change.before, after: change.after,
      policy: change.policy, kind: change.kind, remark: change.remark,
    }));
  const confirmed = await confirmDraftRow(
    db, draft, action, customerId, built.applied, actor, summary,
  );
  return { draft: confirmed, preview, customerId };
}

export async function promotionSchemas(): Promise<any[]> {
  return listTypeSchemas();
}

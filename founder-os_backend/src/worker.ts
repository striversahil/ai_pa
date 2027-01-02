// ─────────────────────────────────────────────────────────────────────────────
// worker.ts — thin entry point.
//
// The application logic lives in src/worker/:
//   context.ts      — Bindings type, bootstrapEnv, deps(), boot, auth, guards,
//                     live broadcast, shared helpers, app factory (middleware).
//   routes/*.ts     — one module per API domain (auth, chat, enquiries, system,
//                     estimates, whatsapp, triggers, runner, autopilot,
//                     automations (registry), session (viewer workspaces),
//                     whatsapp-marketing, events).
//   cron.ts         — native `* * * * *` cron router + GitHub Actions
//                     workflow_dispatch dispatcher.
// ─────────────────────────────────────────────────────────────────────────────
import { EventHub } from './durable/event-hub';
import { AsyncTaskRunner } from './durable/async-task-runner';
import { ChatRoomDO } from './durable/chat-room';
import { createApp } from './worker/context';
import { registerAuthRoutes } from './worker/routes/auth';
import { registerViewAsRoutes } from './worker/routes/view-as';
import { registerChatRoutes } from './worker/routes/chat';
import { registerEnquiryRoutes } from './worker/routes/enquiries';
import { registerEnquiryFileRoutes } from './worker/routes/enquiry-files';
import { registerEnquiryThreadRoutes } from './worker/routes/enquiry-threads';
import { registerSystemRoutes, registerSseRoute } from './worker/routes/system';
import { registerSettingsRoutes } from './worker/routes/settings';
import { registerCrmIrpKeyRoutes } from './worker/routes/crm-irp-keys';
import { registerEstimatesRoutes } from './worker/routes/estimates';
import { registerEstimateCommentRoutes } from './worker/routes/estimate-comments';
import { registerCoreQuoteAdminRoutes } from './worker/routes/core-quotes-admin';
import { registerCoreQuoteTemplateAssetRoutes } from './worker/routes/core-quote-template-assets';
import { registerCoreQuoteRoutes } from './worker/routes/core-quotes';
import { registerCoreQuoteAttachmentRoutes } from './worker/routes/core-quote-attachments';
import { registerTelecallingRoutes } from './worker/routes/telecalling';
import { registerCrmAttachmentRoutes } from './worker/routes/crm-attachments';
import { registerCrmRoutes } from './worker/routes/crm';
import { registerCrmCashRoutes } from './worker/routes/crm-cash';
import { registerCrmSyncRoutes } from './worker/routes/crm-sync';
import { registerWhatsappRoutes } from './worker/routes/whatsapp';
import { registerTriggerRoutes } from './worker/routes/triggers';
import { registerRunnerRoutes } from './worker/routes/runner';
import { registerDataHealthRoutes } from './worker/routes/data-health';
import { registerAutopilotRoutes } from './worker/routes/autopilot';
import { registerAutomationRoutes } from './worker/routes/automations';
import { registerHrAttendanceScannerRoutes } from './worker/routes/hr-attendance-scanner';
import { registerAttendanceDeviceRoutes } from './worker/routes/attendance-device';
import { registerFieldLoggerRoutes } from './worker/routes/field-logger';
import { registerFieldLoggerExpenseRoutes } from './worker/routes/field-logger-expenses';
import { registerFieldLoggerSessionRoutes } from './worker/routes/field-logger-sessions';
import { registerFieldLoggerVisitRoutes } from './worker/routes/field-logger-visits';
import { registerMarketingRoutes } from './worker/routes/whatsapp-marketing';
import { registerSessionRoutes } from './worker/routes/session';
import { registerAccountsRoutes } from './worker/routes/accounts';
import { registerAccountsFileRoutes } from './worker/routes/accounts-files';
import { registerCopilotRoutes } from './worker/routes/copilot';
import { registerProductLineRoutes } from './worker/routes/product-line';
import { registerDigitalMarketingRoutes } from './worker/routes/digital-marketing';
import { registerHumanResourcesRoutes } from './worker/routes/human-resources';
import { registerHrUtilityRoutes } from './worker/routes/hr-utility';
import { registerHrPerformanceRoutes } from './worker/routes/hr-performance';
import { registerHumanResourcesControllerRoutes } from './worker/routes/human-resources-controller';
import { registerHumanResourcesDocumentRoutes } from './worker/routes/human-resources-documents';
import { registerHumanResourcesAssetRoutes } from './worker/routes/human-resources-assets';
import { registerSalesRegionRoutes } from './worker/routes/sales-regions';
import { registerSalesOrganizationRoutes } from './worker/routes/sales-organizations';
import { registerDelegationRoutes } from './worker/routes/delegation';
import { registerMyLeaveRoutes } from './worker/routes/my-leave';
import { registerLinkedinRoutes } from './worker/routes/linkedin';
import { registerEmailRoutes } from './worker/routes/email';
import { registerDebtorsTrackerRoutes } from './worker/routes/debtors-tracker';
import { registerMasterDataRoutes } from './worker/routes/master-data';
import { registerMasterLocationRoutes } from './worker/routes/master-data-locations';
import { registerCustomerTypeRoutes } from './worker/routes/customer-types';
import { registerReportingSheetRoutes } from './worker/routes/reporting-sheet';
import { registerStockRoutes } from './worker/routes/stock';
import { registerEventsRoute } from './worker/routes/events';
import { registerAppUpdateRoutes } from './worker/routes/app-update';
import { registerAndroidRoutes } from './worker/routes/android';
import { registerCallLogRoutes } from './worker/routes/call-log';
import { registerRecordingMp3Routes } from './worker/routes/recording-mp3';
import { registerDialerRoutes } from './worker/routes/dialer';
import { registerCustomerPushRoutes } from './worker/routes/customer-push';
import { registerCampaignRoutes } from './worker/routes/campaigns';
import { registerClientLinkRoutes } from './worker/routes/client-link';
import { registerCustomerLogRoutes } from './worker/routes/customer-log';
import { registerAuditRoutes } from './worker/routes/audit';
import { registerEstimateItemRoutes } from './worker/routes/estimate-items';
import { registerCustomerChangeRoutes } from './worker/routes/customer-changes';
import { registerFieldStaffRoutes } from './worker/routes/field-staff';
import { registerFieldReportingRoutes } from './worker/routes/field-reporting';
import { registerFieldReportingExtraRoutes } from './worker/routes/field-reporting-extras';
import { registerIngestRoutes } from './worker/routes/ingest';
import { registerIntegrationRoutes } from './worker/routes/integrations';
import { registerIntegrationsGatewayRoutes } from './worker/routes/integrations-gateway';
import { registerIntegrationsRunnerRoutes } from './worker/routes/integrations-runner';
import { registerApFlowRoutes } from './worker/routes/ap-flow';
import { registerMessagingRoutes } from './worker/routes/ap-flow-messaging';
import { registerWorkflowStartRoutes } from './worker/routes/workflow-starts';
import { registerSalesObjectionsRoutes } from './worker/routes/sales-objections';
import { registerSalesProductRoutes } from './worker/routes/sales-products';
import { registerLmsRoutes } from './worker/routes/lms';
import { registerOrderSheetRoutes } from './worker/routes/order-sheets';
import { registerNotificationRoutes } from './worker/routes/notifications';
import { registerOpsRoutes } from './worker/routes/ops';
import { registerWorkRoutes } from './worker/routes/work';
import { registerOrgRoutes } from './worker/routes/org';
import { registerOrgChartRoutes } from './worker/routes/org-chart';
import { registerDashboardRoutes } from './worker/routes/dashboards';
import { registerLeadRoutes } from './worker/routes/leads';
import { registerLeadAttributionRoutes } from './worker/routes/leads-attribution';
import { registerLeadFollowupRoutes } from './worker/routes/lead-followups';
import { registerAiRoutes } from './worker/routes/ai';
import { scheduled } from './worker/cron';

const app = createApp();

// ── Route modules ────────────────────────────────────────────────────────────
registerAuthRoutes(app);
// Root "view as" (read-only impersonation) — under /api/auth/, registered here
// so the enter/exit endpoints exist even though the read-only gate lives in
// createApp().
registerViewAsRoutes(app);
registerChatRoutes(app);
registerEnquiryRoutes(app);
registerEnquiryFileRoutes(app);
registerEnquiryThreadRoutes(app);
registerSystemRoutes(app);
registerSettingsRoutes(app);
registerCrmIrpKeyRoutes(app);
registerSseRoute(app);
registerEstimatesRoutes(app);
registerEstimateCommentRoutes(app);
// Sales → Quotation: fixed paths first so `/api/core-quotes/:id` never swallows them.
registerCoreQuoteAdminRoutes(app);
registerCoreQuoteTemplateAssetRoutes(app);
registerCoreQuoteAttachmentRoutes(app);
registerMessagingRoutes(app);
registerWorkflowStartRoutes(app);
registerCoreQuoteRoutes(app);
registerTelecallingRoutes(app);
registerCrmAttachmentRoutes(app);
registerCrmRoutes(app);
registerCrmCashRoutes(app);
registerCrmSyncRoutes(app);
registerWhatsappRoutes(app);
registerTriggerRoutes(app);
registerRunnerRoutes(app);
registerDataHealthRoutes(app);
registerAutopilotRoutes(app);
registerAutomationRoutes(app);
registerSessionRoutes(app);
registerAccountsRoutes(app);
registerAccountsFileRoutes(app);
registerCopilotRoutes(app);
registerProductLineRoutes(app);
registerDigitalMarketingRoutes(app);
registerHumanResourcesRoutes(app);
registerHrUtilityRoutes(app);
registerHrPerformanceRoutes(app);
registerHumanResourcesControllerRoutes(app);
registerHumanResourcesDocumentRoutes(app);
registerHumanResourcesAssetRoutes(app);
registerSalesRegionRoutes(app);
registerSalesOrganizationRoutes(app);
registerDelegationRoutes(app);
registerMyLeaveRoutes(app);
registerLinkedinRoutes(app);
registerEmailRoutes(app);
registerDebtorsTrackerRoutes(app);
registerMasterLocationRoutes(app);
registerMasterDataRoutes(app);
registerCustomerTypeRoutes(app);
registerReportingSheetRoutes(app);
registerStockRoutes(app);
registerMarketingRoutes(app);
registerEventsRoute(app);
registerAppUpdateRoutes(app);
registerAndroidRoutes(app);
registerCallLogRoutes(app);
registerRecordingMp3Routes(app);
registerDialerRoutes(app);
registerCustomerPushRoutes(app);
registerCampaignRoutes(app);
registerClientLinkRoutes(app);
registerCustomerLogRoutes(app);
registerAuditRoutes(app);
registerEstimateItemRoutes(app);
registerCustomerChangeRoutes(app);
registerFieldStaffRoutes(app);
registerFieldReportingRoutes(app);
registerFieldReportingExtraRoutes(app);
// Integration hub: the public webhook door first, then the root-only console.
registerApFlowRoutes(app);
registerIngestRoutes(app);
registerIntegrationRoutes(app);
// Unified gateway console + runner API. Registered AFTER the hub so the literal
// /instances|/manifest|/ingested paths are matched before the hub's /:id routes.
registerIntegrationsGatewayRoutes(app);
registerIntegrationsRunnerRoutes(app);
registerSalesObjectionsRoutes(app);
registerSalesProductRoutes(app);
registerLmsRoutes(app);
registerOrderSheetRoutes(app);
// Registered BEFORE work.ts so the richer notification API owns
// /api/notifications (work.ts keeps the legacy Phase-6a handlers).
registerNotificationRoutes(app);
registerOpsRoutes(app);
registerWorkRoutes(app);
registerOrgRoutes(app);
registerOrgChartRoutes(app);
registerDashboardRoutes(app);
registerLeadRoutes(app);
registerLeadAttributionRoutes(app);
registerLeadFollowupRoutes(app);
registerAiRoutes(app);
// Attendance scanner: HR tools (office QR + pairing codes) and the paired phone.
registerHrAttendanceScannerRoutes(app);
registerAttendanceDeviceRoutes(app);
// Field Logger: Sales Dashboard pairing console + the paired field phone.
registerFieldLoggerRoutes(app);
registerFieldLoggerExpenseRoutes(app);
registerFieldLoggerSessionRoutes(app);
registerFieldLoggerVisitRoutes(app);

export default {
  fetch: app.fetch,
  // The shared `crm` queue: ack anything that is not ours, dedupe the rest.
  async queue(batch: any): Promise<void> {
    const { handleAttendanceQueue } = await import('./automations/human-resources/attendance-queue');
    await handleAttendanceQueue(batch);
  },
  scheduled,
};
export { EventHub, AsyncTaskRunner, ChatRoomDO };

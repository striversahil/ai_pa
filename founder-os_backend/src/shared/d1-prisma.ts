function randomUUID(): string {
  const g = globalThis as any;
  if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
  if (g.crypto && typeof g.crypto.randomUUID !== 'function' && g.crypto.getRandomValues) {
    const buf = new Uint8Array(16);
    g.crypto.getRandomValues(buf);
    buf[6] = (buf[6] & 0x0f) | 0x40;
    buf[8] = (buf[8] & 0x3f) | 0x80;
    const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

export interface D1DatabaseLike {
  prepare(query: string): {
    bind(...params: any[]): D1StatementLike;
    first<T = unknown>(): Promise<T | null>;
    all<T = unknown>(): Promise<{ results: T[] }>;
    run(): Promise<{ meta: { changes: number; last_row_id: number } }>;
  };
  batch(statements: any[]): Promise<any[]>;
}

export interface D1StatementLike {
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number; last_row_id: number } }>;
}

const BOOL_FIELDS: Record<string, string[]> = {
  Contact: ['isGroup', 'hasInbound'],
  Message: ['processed', 'isHistorical'],
  Email: ['processed'],
  Digest: ['requiresFounder'],
  Estimate: ['skipMatching', 'skipAssignment', 'detailsCaptured', 'detailsFailed'],
  Classification: ['meaningfulUpdate'],
  Automation: ['enabled'],
  MarketingCampaign: ['enabled'],
  Token: [],
  Telecaller: ['assignEstimateFollowUps', 'active'],
  EstimateAssignment: [],
  Enquiry: [],
  EnquiryComment: [],
  SoAttachment: [],
  Accountant: ['deleted'],
  AccountsTaskTemplate: ['active', 'isShared'],
  AccountsTaskLog: [],
  AccountsTaskAttachment: [],
  DigitalMarketingManager: ['deleted'],
  DigitalMarketingTaskTemplate: ['active', 'isShared'],
  DigitalMarketingTaskLog: [],
  DigitalMarketingTaskAttachment: [],
  DigitalMarketingAd: [],
  DigitalMarketingAdAttachment: [],
  DigitalMarketingOpenTask: [],
  DigitalMarketingOpenTaskEntry: [],
  DigitalMarketingOpenTaskAttachment: [],
  HumanResourcesMember: ['deleted', 'active', 'useCharacterName', 'salesAssignFollowUps'],
  HumanResourcesShift: ['active'],
  HumanResourcesDocumentType: ['required', 'active'],
  HumanResourcesMemberDocument: ['deleted'],
  HumanResourcesExpenseCategory: ['active'],
  HumanResourcesInventoryCategory: ['active', 'isBoard'],
  HumanResourcesAssetType: ['active'],
  HumanResourcesAsset: ['deleted'],
  HumanResourcesPositionAsset: ['required'],
  HumanResourcesUtilityContact: ['deleted'],
  HumanResourcesCleaningTask: ['active', 'deleted'],
  HumanResourcesCleaningCheck: ['done'],
  HumanResourcesLeaveType: ['paidDefault', 'active'],
  SalesRegion: ['active'],
  SalesOrganization: ['active', 'isDefault'],
  OrgChartPosition: ['isTop', 'isHead', 'active'],
  HumanResourcesTask: ['deleted'],
  HumanResourcesExpense: ['deleted'],
  HumanResourcesFundTxn: ['deleted'],
  HumanResourcesSalaryComponent: ['deleted', 'isBasic'],
  HumanResourcesSalaryTemplate: ['isDefault', 'deleted'],
  HumanResourcesSalaryTemplateComponent: ['isBasic', 'deleted'],
  HumanResourcesAttendance: ['deleted'],
  AttendanceSite: ['active'],
  AttendanceQr: ['active'],
  AttendanceDevice: ['revokedAt'],
  FieldDevice: ['revokedAt'],
  HumanResourcesLeave: ['deleted', 'paid'],
  HumanResourcesSalarySlip: [],
  HumanResourcesInventoryItem: ['deleted'],
  HumanResourcesInventoryTxn: ['deleted'],
  ProductItem: ['active', 'concluded', 'orderSheetEnabled'],
  KypGuide: ['isRequired', 'active'],
  Vendor: ['active'],
  VendorRate: ['active'],
  SellingRate: ['active'],
  StockItem: ['active'],
  StockMovement: [],
  StockLocation: ['active'],
  StockReservation: [],
  LinkedinPost: ['hasImage', 'picked'],
  DebtorInvoice: ['deleted'],
  DebtorInvoiceAttachment: [],
  DispatchCashEntry: ['deleted'],
  PaymentCollection: ['deleted'],
  PaymentCustomer: ['whatsappOptIn'],
  PaymentReminder: [],
  DebtorsExportEvent: [],
  DebtorsTopPick: [],
  PaymentCustomerRemark: ['deleted'],
  ManualCallLog: [],
  FieldVisit: [],
  FieldMillVisit: ['isNewSuggested', 'followUpNeeded'],
  FieldExpense: [],
  FieldFollowup: [],
  DeviceRegistration: ['loggingOnly'],
  DeviceCall: [],
  DevicePairCode: [],
  CrmSoItem: ['isLocalAdded'],
  CoreNotificationPref: ['enabled'],
  HlpDashboard: ['active'],
  HlpFlag: ['enabled'],
  CoreRole: ['isSystem'],
  CoreDepartment: ['active'],
  CorePosition: ['active'],
  CoreTeam: ['active'],
  CoreRegion: ['active'],
  CoreEmpDept: ['isPrimary'],
  CoreEmpPosition: ['isPrimary'],
  CoreServiceAccount: ['active'],
  CorePermRule: ['active'],
  CoreAccessConfig: ['logViews'],
  CoreFieldPolicy: ['editable', 'derived'],
  HlpIntegrationInstance: ['enabled'],
  CrmIrpSigningKey: ['enabled'],
  HlpIngestedData: [],
};

const DATE_FIELDS: Record<string, string[]> = {
  Contact: ['lastMessageAt', 'createdAt', 'updatedAt'],
  Message: ['timestamp', 'classifiedAt', 'slaDeadline', 'createdAt'],
  OutboundIntent: ['createdAt', 'enqueuedAt'],
  Email: ['createdAt'],
  Digest: ['createdAt'],
  Task: ['deadline', 'createdAt'],
  ChatPendingItem: ['dueDate', 'createdAt', 'resolvedAt'],
  ChatNote: ['createdAt', 'updatedAt'],
  FounderNote: ['createdAt'],
  Estimate: ['lastSyncTime'],
  Classification: ['processedAt'],
  AuditLog: ['createdAt'],
  BrainContext: ['indexedAt', 'eventDate'],
  Automation: ['lastRunAt', 'createdAt', 'updatedAt'],
  AutomationRun: ['createdAt'],
  PriceQuote: ['quotedAt', 'createdAt'],
  Setting: ['updatedAt'],
  MarketingCampaign: ['scheduledAt', 'lastRunAt', 'createdAt', 'updatedAt'],
  MarketingLead: ['sentAt', 'deliveredAt', 'readAt', 'createdAt'],
  MarketingCampaignRun: ['startedAt', 'finishedAt'],
  Token: ['createdAt', 'updatedAt'],
  Telecaller: ['createdAt', 'absentSince'],
  EstimateAssignment: ['assignedAt'],
  Accountant: ['createdAt'],
  AccountsTaskTemplate: ['createdAt', 'updatedAt'],
  AccountsTaskLog: ['createdAt', 'updatedAt', 'lateNoteAt'],
  AccountsTaskAttachment: ['createdAt'],
  DigitalMarketingManager: ['createdAt'],
  DigitalMarketingTaskTemplate: ['createdAt', 'updatedAt'],
  DigitalMarketingTaskLog: ['createdAt', 'updatedAt'],
  DigitalMarketingTaskAttachment: ['createdAt'],
  DigitalMarketingAd: ['createdAt', 'updatedAt'],
  DigitalMarketingAdAttachment: ['createdAt'],
  DigitalMarketingOpenTask: ['createdAt', 'updatedAt'],
  DigitalMarketingOpenTaskEntry: ['createdAt', 'updatedAt'],
  DigitalMarketingOpenTaskAttachment: ['createdAt'],
  HumanResourcesMember: ['createdAt', 'salaryTemplateAppliedAt', 'salesAbsentSince'],
  HumanResourcesShift: ['createdAt', 'updatedAt'],
  HumanResourcesDocumentType: ['createdAt', 'updatedAt'],
  HumanResourcesMemberDocument: ['createdAt', 'updatedAt'],
  HumanResourcesExpenseCategory: ['createdAt', 'updatedAt'],
  HumanResourcesInventoryCategory: ['createdAt', 'updatedAt'],
  HumanResourcesAssetType: ['createdAt', 'updatedAt'],
  HumanResourcesAsset: ['createdAt', 'updatedAt'],
  HumanResourcesPositionAsset: ['createdAt', 'updatedAt'],
  HumanResourcesUtilityContact: ['createdAt', 'updatedAt'],
  HumanResourcesCleaningTask: ['createdAt', 'updatedAt'],
  HumanResourcesCleaningCheck: ['markedAt', 'createdAt', 'updatedAt'],
  SalesRegion: ['createdAt', 'updatedAt'],
  SalesOrganization: ['createdAt', 'updatedAt'],
  OrgChartPosition: ['createdAt', 'updatedAt'],
  HumanResourcesTask: ['createdAt', 'updatedAt'],
  HumanResourcesExpense: ['createdAt', 'updatedAt'],
  HumanResourcesFundTxn: ['createdAt', 'updatedAt'],
  HumanResourcesSalaryComponent: ['createdAt', 'updatedAt'],
  HumanResourcesSalaryTemplate: ['createdAt', 'updatedAt'],
  HumanResourcesSalaryTemplateComponent: ['createdAt', 'updatedAt'],
  HumanResourcesAttendance: ['createdAt', 'updatedAt'],
  AttendanceSite: ['createdAt', 'updatedAt'],
  AttendanceQr: ['createdAt', 'rotatedAt'],
  AttendancePairingCode: ['expiresAt', 'usedAt', 'createdAt'],
  FieldPairingCode: ['expiresAt', 'usedAt', 'createdAt'],
  FieldDevice: ['createdAt', 'lastSeenAt', 'revokedAt'],
  FieldStaffPosting: ['assignedAt', 'createdAt', 'updatedAt'],
  FieldExpenseReport: ['submittedAt', 'reviewedAt', 'createdAt', 'updatedAt'],
  FieldExpenseReceipt: ['createdAt'],
  FieldVisitAttachment: ['createdAt'],
  AttendanceDevice: ['createdAt', 'lastSeenAt', 'revokedAt'],
  AttendancePunch: ['capturedAt', 'createdAt'],
  AttendanceQueueOutbox: ['createdAt', 'lastAttemptAt', 'sentAt'],
  AttendanceQueueEvent: ['receivedAt'],
  HumanResourcesLeave: ['createdAt', 'updatedAt', 'decidedAt'],
  HumanResourcesHoliday: ['createdAt', 'updatedAt'],
  HumanResourcesPolicy: ['createdAt', 'updatedAt', 'pdfUploadedAt'],
  HumanResourcesLeaveType: ['createdAt', 'updatedAt'],
  SalesHoliday: ['createdAt'],
  HumanResourcesSalarySlip: ['finalizedAt', 'paidAt', 'createdAt', 'updatedAt'],
  HumanResourcesInventoryItem: ['createdAt', 'updatedAt'],
  HumanResourcesInventoryTxn: ['createdAt'],
  HumanResourcesHiringPosition: ['createdAt', 'updatedAt'],
  HumanResourcesPositionDoc: ['createdAt', 'updatedAt'],
  HumanResourcesHiringDoc: ['createdAt', 'updatedAt'],
  HumanResourcesTaskLog: ['createdAt'],
  Enquiry: ['createdAt', 'updatedAt'],
  EnquiryComment: ['createdAt'],
  LeadFollowup: ['createdAt'],
  ProductItem: ['createdAt', 'updatedAt', 'concludedAt'],
  KypGuide: ['createdAt', 'updatedAt'],
  ProductAttachment: ['createdAt', 'updatedAt'],
  Vendor: ['createdAt', 'updatedAt'],
  VendorRate: ['quotedAt', 'createdAt', 'updatedAt'],
  SellingRate: ['createdAt', 'updatedAt'],
  PriceRequest: ['createdAt', 'updatedAt', 'decidedAt'],
  StockItem: ['createdAt', 'updatedAt'],
  StockMovement: ['createdAt'],
  StockLocation: ['createdAt'],
  StockReservation: ['createdAt'],
  SoAttachment: ['createdAt'],
  LinkedinPost: ['postedAt', 'createdAt'],
  DebtorInvoice: ['createdAt', 'updatedAt'],
  DebtorInvoiceAttachment: ['createdAt'],
  DispatchCashEntry: ['createdAt', 'updatedAt'],
  PaymentCollection: ['createdAt'],
  PaymentCustomer: ['optInAt', 'createdAt', 'updatedAt', 'regionMatchedAt'],
  PaymentReminder: ['createdAt'],
  DebtorsExportEvent: ['createdAt'],
  DebtorsTopPick: ['createdAt'],
  PaymentCustomerRemark: ['createdAt', 'deletedAt'],
  ManualCallLog: ['createdAt', 'updatedAt'],
  FieldVisit: ['checkInAt', 'lastPingAt', 'checkOutAt', 'createdAt', 'updatedAt'],
  FieldMillVisit: ['createdAt', 'updatedAt'],
  FieldExpense: ['createdAt'],
  FieldFollowup: ['createdAt', 'updatedAt'],
  DeviceRegistration: ['consentAt', 'lastSeenAt', 'createdAt', 'updatedAt', 'revokedAt'],
  DevicePairCode: ['expiresAt', 'usedAt', 'createdAt'],
  CoreDomainEvent: ['occurredAt'],
  CoreRowChange: ['occurredAt'],
  CoreAuditEvent: ['occurredAt'],
  CoreAccessLog: ['occurredAt'],
  CoreZohoLink: ['importedAt'],
  CoreAction: ['dueAt', 'nextEscalationAt', 'completedAt', 'createdAt', 'updatedAt'],
  CoreActionEvent: ['createdAt'],
  CoreNotification: ['createdAt', 'sentAt'],
  CoreNotificationPref: ['updatedAt'],
  CoreNotificationTemplate: ['updatedAt'],
  CoreSystemJob: ['startedAt', 'finishedAt'],
  CoreDepartment: ['createdAt', 'updatedAt'],
  CorePosition: ['createdAt', 'updatedAt'],
  CoreTeam: ['createdAt', 'updatedAt'],
  CoreRegion: ['createdAt', 'updatedAt'],
  CoreEmployee: ['absentSince', 'createdAt', 'updatedAt'],
  CoreEmpDept: ['validFrom', 'validTo'],
  CoreEmpPosition: ['validFrom', 'validTo'],
  CoreEmpRegion: ['validFrom', 'validTo'],
  CoreTeamMember: ['validFrom', 'validTo'],
  CoreReportLine: ['validFrom', 'validTo'],
  CoreUserLink: ['createdAt'],
  CoreServiceAccount: ['lastUsedAt', 'createdAt', 'updatedAt'],
  CoreRole: ['createdAt', 'updatedAt'],
  CoreEmpRole: ['validFrom', 'validTo'],
  CorePermRule: ['createdAt', 'updatedAt'],
  CoreAccessConfig: ['updatedAt'],
  CoreCustomer: ['lastEstimateDate', 'lastSalesOrderDate', 'reviewedAt', 'createdAt', 'updatedAt'],
  CoreSale: ['createdAt', 'updatedAt'],
  CoreEnquiry: ['createdAt', 'updatedAt'],
  CoreCredit: ['createdAt'],
  CoreSalesOrder: ['firstSeenAt', 'lastSeenAt', 'deletedDetectedAt', 'localCancelledAt', 'createdAt', 'updatedAt'],
  CoreSoLine: ['dispatchedAt', 'scheduledAt', 'removedAt', 'createdAt', 'updatedAt'],
  CoreStageEvent: ['createdAt'],
  CoreDispatchProof: ['createdAt'],
  CoreAttachment: ['createdAt'],
  CoreStockEntry: ['createdAt'],
  CoreReservation: ['createdAt'],
  CoreWarehouse: ['createdAt'],
  CoreReceipt: ['invoiceDate', 'createdAt', 'updatedAt'],
  CorePromise: ['createdAt', 'updatedAt'],
  CoreLead: ['createdAt', 'updatedAt'],
  CoreFieldPolicy: ['updatedAt'],
  HlpDashboard: ['createdAt', 'updatedAt'],
  HlpWidget: [],
  HlpFlag: ['updatedAt'],
  HlpCursor: ['updatedAt'],
  HlpIntegrationInstance: ['createdAt', 'updatedAt'],
  HlpIngestedData: ['receivedAt', 'processedAt'],
  DeviceCall: ['attemptAt', 'ringStartAt', 'connectAt', 'endAt', 'recordingUploadedAt', 'receivedAt', 'createdAt', 'updatedAt'],
  TelecallerScoreEvent: ['createdAt'],
  DepartmentScoreEvent: ['createdAt'],
  CrmOrderAction: ['createdAt'],
  CrmSalesOrder: ['firstSeenAt', 'lastSeenAt', 'deletedDetectedAt', 'billingAddressEditedAt', 'shippingAddressEditedAt', 'localCancelledAt', 'detailsEditedAt', 'createdAt', 'updatedAt'],
  CrmSoItem: ['dispatchedAt', 'scheduledAt', 'removedAt', 'createdAt', 'updatedAt'],
  CrmScheduleEvent: ['createdAt'],
  CrmDispatchProof: ['createdAt'],
  CrmDispatchInvoice: ['createdAt', 'usedAt'],
  CrmIrpSigningKey: ['createdAt', 'updatedAt'],
  WaTask: ['lastInboundAt', 'lastOutboundAt', 'waitingSince', 'waitTimeoutAt', 'followUpDueAt', 'createdAt', 'updatedAt'],
  MessageLineage: ['createdAt'],
  WaTaskHistory: ['occurredAt'],
  WaAction: ['createdAt', 'executedAt'],
  OverrideLog: ['overriddenAt'],
};

const ID_FIELDS: Record<string, string> = {
  Contact: 'id',
  Message: 'id',
  OutboundIntent: 'id',
  Email: 'id',
  Digest: 'id',
  Task: 'id',
  ChatPendingItem: 'id',
  ChatNote: 'chatId',
  FounderNote: 'id',
  Estimate: 'estimateId',
  Comment: 'commentId',
  Classification: 'estimateId',
  AuditLog: 'id',
  BrainContext: 'id',
  Automation: 'id',
  AutomationRun: 'id',
  PriceQuote: 'id',
  Setting: 'key',
  MarketingCampaign: 'id',
  MarketingLead: 'id',
  MarketingCampaignRun: 'id',
  Token: 'id',
  Telecaller: 'id',
  EstimateAssignment: 'id',
  Enquiry: 'id',
  EnquiryComment: 'id',
  LeadFollowup: 'id',
  SoAttachment: 'id',
  DepartmentScoreEvent: 'id',
  CrmOrderAction: 'id',
  CrmSalesOrder: 'id',
  CrmSoItem: 'id',
  core_quote: 'id',
  core_quote_item: 'id',
  core_quote_comment: 'id',
  core_quote_so_link: 'quoteId',
  core_quote_attachment: 'id',
  core_quote_delegation: 'quoteId',
  core_quote_delegation_event: 'id',
  CrmScheduleEvent: 'id',
  CrmDispatchProof: 'id',
  CrmDispatchInvoice: 'id',
  CrmIrpSigningKey: 'id',
  TelecallerScoreEvent: 'id',
  WaTask: 'id',
  MessageLineage: 'id',
  WaTaskHistory: 'id',
  WaAction: 'id',
  OverrideLog: 'id',
  Accountant: 'id',
  AccountsTaskTemplate: 'id',
  AccountsTaskLog: 'id',
  AccountsTaskAttachment: 'id',
  DigitalMarketingManager: 'id',
  DigitalMarketingTaskTemplate: 'id',
  DigitalMarketingTaskLog: 'id',
  DigitalMarketingTaskAttachment: 'id',
  DigitalMarketingAd: 'id',
  DigitalMarketingAdAttachment: 'id',
  DigitalMarketingOpenTask: 'id',
  DigitalMarketingOpenTaskEntry: 'id',
  DigitalMarketingOpenTaskAttachment: 'id',
  HumanResourcesMember: 'id',
  HumanResourcesShift: 'id',
  HumanResourcesTask: 'id',
  HumanResourcesExpense: 'id',
  HumanResourcesFundTxn: 'id',
  HumanResourcesSalaryComponent: 'id',
  HumanResourcesSalaryTemplate: 'id',
  HumanResourcesSalaryTemplateComponent: 'id',
  HumanResourcesAttendance: 'id',
  HumanResourcesLeave: 'id',
  HumanResourcesHoliday: 'id',
  HumanResourcesPolicy: 'id',
  HumanResourcesLeaveType: 'id',
  SalesHoliday: 'day',
  HumanResourcesSalarySlip: 'id',
  HumanResourcesInventoryItem: 'id',
  HumanResourcesInventoryTxn: 'id',
  HumanResourcesHiringPosition: 'id',
  HumanResourcesPositionDoc: 'id',
  HumanResourcesHiringDoc: 'id',
  HumanResourcesDocumentType: 'id',
  HumanResourcesMemberDocument: 'id',
  HumanResourcesExpenseCategory: 'id',
  HumanResourcesInventoryCategory: 'id',
  HumanResourcesAssetType: 'id',
  HumanResourcesAsset: 'id',
  HumanResourcesPositionAsset: 'id',
  HumanResourcesUtilityContact: 'id',
  HumanResourcesCleaningTask: 'id',
  HumanResourcesCleaningCheck: 'id',
  SalesRegion: 'id',
  SalesOrganization: 'id',
  OrgChartPosition: 'id',
  HumanResourcesTaskLog: 'id',
  ProductItem: 'id',
  KypGuide: 'id',
  ProductAttachment: 'id',
  Vendor: 'id',
  VendorRate: 'id',
  SellingRate: 'id',
  PriceRequest: 'id',
  StockItem: 'id',
  StockMovement: 'id',
  StockLocation: 'id',
  StockReservation: 'id',
  LinkedinPost: 'id',
  DebtorInvoice: 'id',
  DebtorInvoiceAttachment: 'id',
  DebtorInvoiceReceivedEvent: 'id',
  DispatchCashEntry: 'id',
  PaymentCollection: 'id',
  PaymentCustomer: 'id',
  PaymentReminder: 'id',
  DebtorsExportEvent: 'id',
  DebtorsTopPick: 'id',
  PaymentCustomerRemark: 'id',
  ManualCallLog: 'id',
  FieldVisit: 'id',
  FieldMillVisit: 'id',
  FieldExpenseReport: 'id',
  FieldFollowup: 'id',
  DeviceRegistration: 'id',
  DeviceCall: 'id',
  DevicePairCode: 'code',
  CoreDomainEvent: 'sequence',
  CoreRowChange: 'id',
  CoreAuditEvent: 'id',
  CoreAccessLog: 'id',
  CoreZohoLink: 'id',
  CoreAction: 'id',
  CoreActionEvent: 'id',
  CoreNotification: 'id',
  CoreNotificationPref: 'id',
  CoreNotificationTemplate: 'key',
  CoreSystemJob: 'id',
  CoreDepartment: 'id',
  CorePosition: 'id',
  CoreTeam: 'id',
  CoreRegion: 'id',
  CoreEmployee: 'id',
  CoreEmpDept: 'id',
  CoreEmpPosition: 'id',
  CoreEmpRegion: 'id',
  CoreTeamMember: 'id',
  CoreReportLine: 'id',
  CoreUserLink: 'authUserId',
  CoreServiceAccount: 'id',
  CoreRole: 'id',
  CoreEmpRole: 'id',
  CorePermRule: 'id',
  CoreAccessConfig: 'entityType',
  CoreCustomer: 'id',
  CoreSale: 'id',
  CoreEnquiry: 'id',
  CoreCredit: 'id',
  CoreSalesOrder: 'id',
  CoreSoLine: 'id',
  CoreStageEvent: 'id',
  CoreDispatchProof: 'id',
  CoreAttachment: 'id',
  CoreStockEntry: 'id',
  CoreReservation: 'id',
  CoreWarehouse: 'id',
  CoreReceipt: 'id',
  CorePromise: 'id',
  CoreLead: 'id',
  CoreFieldPolicy: 'id',
  CoreSeries: 'key',
  HlpDashboard: 'id',
  HlpWidget: 'id',
  HlpFlag: 'key',
  HlpCursor: 'consumerKey',
  HlpIntegrationInstance: 'id',
  HlpIngestedData: 'id',
  AttendancePairingCode: 'id',
  // The scanner's own rows are all created through prisma.create() with no
  // explicit id (mig 0224). Without an entry here the INSERT lands id NULL and
  // the create() read-back throws - pairing answered 500 "Request failed".
  AttendanceSite: 'id',
  AttendanceQr: 'id',
  AttendanceDevice: 'id',
  AttendancePunch: 'id',
  FieldPairingCode: 'id',
  FieldDevice: 'id',
  FieldStaffPosting: 'id',
  FieldExpenseReceipt: 'id',
  FieldVisitAttachment: 'id',
  AttendanceQueueOutbox: 'eventId',
  AttendanceQueueEvent: 'eventId',
};

const UNIQUE_FIELDS: Record<string, string[]> = {
  Contact: ['chatId'],
  Message: ['wahaMessageId'],
  BrainContext: ['source', 'sourceId'],
  Automation: ['slug'],
  AutomationRun: ['automationId', 'dedupKey'],
  MarketingLead: ['campaignId', 'phoneNumber'],
  PriceQuote: ['messageId'],
  MessageLineage: ['waMessageId'],
  DebtorInvoice: ['invoiceNo', 'customerName'],
  DebtorInvoiceAttachment: ['kvKey'],
  DebtorsTopPick: ['customerKey'],
  PaymentCollection: ['dedupKey'],
  PaymentCustomer: ['customerKey'],
  PaymentReminder: ['dedupKey'],
  HumanResourcesHiringPosition: ['nameKey'],
  HumanResourcesLeaveType: ['code', 'nameKey'],
  HumanResourcesPositionDoc: ['kvKey'],
  HumanResourcesDocumentType: ['nameKey'],
  HumanResourcesMemberDocument: ['kvKey'],
  HumanResourcesExpenseCategory: ['nameKey'],
  HumanResourcesInventoryCategory: ['nameKey'],
  HumanResourcesAssetType: ['nameKey'],
  HumanResourcesPositionAsset: ['orgPositionId', 'assetTypeId'],
  HumanResourcesCleaningCheck: ['taskId', 'date'],
  SalesRegion: ['code'],
  SalesOrganization: ['code'],
  OrgChartPosition: ['titleKey'],
  ProductItem: ['name'],
  Vendor: ['name'],
  StockItem: ['sku'],
  ManualCallLog: ['telecallerId', 'day'],
  DigitalMarketingOpenTaskEntry: ['taskId', 'date'],
  DigitalMarketingOpenTaskAttachment: ['kvKey'],
  CoreEmployee: ['employeeCode'],
  CoreDepartment: ['code'],
  CorePosition: ['code'],
  CoreRegion: ['code'],
  CoreRole: ['key'],
  CoreServiceAccount: ['key'],
  CoreUserLink: ['employeeId'],
  CoreCustomer: ['zohoCustomerId'],
  CoreLead: ['dedupKey'],
  CoreFieldPolicy: ['entityType', 'fieldName'],
  DeviceRegistration: ['tokenHash'],
  DeviceCall: ['idempotencyKey'],
  HlpIntegrationInstance: ['provider', 'instanceKey'],
  HlpIngestedData: ['source', 'externalEventId'],
  AttendanceQr: ['token'],
  AttendancePairingCode: ['codeHash'],
  AttendanceDevice: ['tokenHash'],
  AttendancePunch: ['punchId'],
  FieldPairingCode: ['codeHash'],
  FieldDevice: ['tokenHash'],
  FieldStaffPosting: ['memberId'],
  FieldExpenseReceipt: ['r2Key'],
  FieldVisitAttachment: ['r2Key'],
  FieldExpenseReport: ['memberId', 'day'],
};

const FLOAT_FIELDS: Record<string, string[]> = {
  // Sales → Quotation (mig 0222). No DATE/BOOL fields: timestamps are ISO TEXT.
  core_quote: ['gstPctDefault', 'subTotal', 'gstTotal', 'total', 'txDiscountValue', 'shippingCharge', 'shippingGstPct', 'roundOff'],
  core_quote_item: ['qty', 'rate', 'discountPct', 'gstPct', 'gstAmount', 'amount'],
  core_quote_comment: [],
  core_quote_so_link: [],
  core_quote_attachment: [],
  core_quote_delegation: [],
  core_quote_delegation_event: [],
  Estimate: ['total'],
  PriceQuote: ['unitPrice'],
  VendorRate: ['pricePerUnit', 'discountPercent', 'baseRate', 'weightPerUnit'],
  SellingRate: ['pricePerUnit'],
  MessageLineage: ['confidence'],
  WaTaskHistory: ['confidence'],
  CrmSalesOrder: ['value', 'packagingCharge', 'packagingBase', 'packagingGstPct', 'txDiscountValue', 'shippingCharge', 'shippingGstPct', 'roundOff'],
  CrmSoItem: ['qty', 'rate', 'itemTotal', 'gstPct', 'dispatchedQty', 'amendedQty', 'amendedRate', 'amendedGstPct'],
  OverrideLog: ['systemConfidence'],
  HumanResourcesSalaryComponent: ['value', 'cap', 'floor'],
  HumanResourcesSalaryTemplateComponent: ['value', 'cap', 'floor'],
  HumanResourcesLeave: ['days'],
  HumanResourcesSalarySlip: ['workingDays', 'eligibleDays', 'payableDays', 'presentDays', 'halfDays', 'absentDays', 'paidLeaveDays', 'unpaidLeaveDays', 'holidayDays', 'unmarkedDays', 'perDay', 'monthlyGross', 'earnedGross', 'absenceDeduction', 'componentDeductions', 'manualDeductions', 'totalDeductions', 'netPay'],
  HumanResourcesMember: ['salaryInputAmount'],
  StockItem: ['reorderLevel', 'minLevel', 'maxLevel', 'unitFactor', 'purchaseRate', 'saleRate', 'avgDailyConsumption', 'leadTimeDays', 'safetyFactor', 'moq', 'onHand', 'reserved', 'avgCost'],
  StockMovement: ['qty', 'rate'],
  StockReservation: ['qty'],
  HumanResourcesInventoryItem: ['reorderLevel', 'unitCost'],
  HumanResourcesInventoryTxn: ['quantity'],
  DebtorInvoice: ['invoiceAmount', 'baseReceived', 'collectedAtImport'],
  PaymentCustomer: ['regionScore'],
  DispatchCashEntry: ['amount'],
  PaymentCollection: ['amount'],
  PaymentReminder: ['amount'],
  AccountsTaskTemplate: ['amount'],
  AccountsTaskLog: ['paidAmount'],
  DigitalMarketingAd: ['amountSpent'],
  CoreLead: ['expectedRateAmount', 'quotedRateAmount'],
  // Attendance scanner (mig 0224): geofence + the device's GPS fix.
  AttendanceSite: ['latitude', 'longitude'],
  AttendancePunch: ['latitude', 'longitude', 'accuracyM', 'distanceM'],
};

const RELATIONS: Record<string, Record<string, { model: string; fk: string; one?: boolean }>> = {
  CrmSalesOrder: {
    items: { model: 'CrmSoItem', fk: 'soId' },
    events: { model: 'CrmScheduleEvent', fk: 'soId' },
  },
  CrmSoItem: { order: { model: 'CrmSalesOrder', fk: 'soId', one: true } },
  CrmScheduleEvent: { order: { model: 'CrmSalesOrder', fk: 'soId', one: true } },
  Estimate: {
    comments: { model: 'Comment', fk: 'estimateId' },
    classification: { model: 'Classification', fk: 'estimateId', one: true },
  },
  Comment: { estimate: { model: 'Estimate', fk: 'estimateId', one: true } },
  Classification: { estimate: { model: 'Estimate', fk: 'estimateId', one: true } },
  Automation: { runs: { model: 'AutomationRun', fk: 'automationId' } },
  AutomationRun: { automation: { model: 'Automation', fk: 'automationId', one: true } },
  MarketingCampaign: {
    leads: { model: 'MarketingLead', fk: 'campaignId' },
    runs: { model: 'MarketingCampaignRun', fk: 'campaignId' },
  },
  MarketingLead: { campaign: { model: 'MarketingCampaign', fk: 'campaignId', one: true } },
  MarketingCampaignRun: { campaign: { model: 'MarketingCampaign', fk: 'campaignId', one: true } },
  Telecaller: { assignments: { model: 'EstimateAssignment', fk: 'telecallerId' }, scoreEvents: { model: 'TelecallerScoreEvent', fk: 'telecallerId' } },
  EstimateAssignment: {
    telecaller: { model: 'Telecaller', fk: 'telecallerId', one: true },
    estimate: { model: 'Estimate', fk: 'estimateId', one: true },
  },
  TelecallerScoreEvent: {
    telecaller: { model: 'Telecaller', fk: 'telecallerId', one: true },
  },
  WaTask: {
    history: { model: 'WaTaskHistory', fk: 'taskId' },
    actions: { model: 'WaAction', fk: 'taskId' },
  },
  MessageLineage: {
    task: { model: 'WaTask', fk: 'taskId', one: true },
  },
  WaTaskHistory: {
    task: { model: 'WaTask', fk: 'taskId', one: true },
  },
  WaAction: {
    task: { model: 'WaTask', fk: 'taskId', one: true },
  },
  OverrideLog: {
    task: { model: 'WaTask', fk: 'taskId', one: true },
  },
  Accountant: { logs: { model: 'AccountsTaskLog', fk: 'accountantId' } },
  AccountsTaskTemplate: { logs: { model: 'AccountsTaskLog', fk: 'templateId' } },
  AccountsTaskLog: {
    template: { model: 'AccountsTaskTemplate', fk: 'templateId', one: true },
    accountant: { model: 'Accountant', fk: 'accountantId', one: true },
    attachments: { model: 'AccountsTaskAttachment', fk: 'logId' },
  },
  AccountsTaskAttachment: {
    log: { model: 'AccountsTaskLog', fk: 'logId', one: true },
  },
  DigitalMarketingManager: { logs: { model: 'DigitalMarketingTaskLog', fk: 'accountantId' } },
  DigitalMarketingTaskTemplate: { logs: { model: 'DigitalMarketingTaskLog', fk: 'templateId' } },
  DigitalMarketingTaskLog: {
    template: { model: 'DigitalMarketingTaskTemplate', fk: 'templateId', one: true },
    accountant: { model: 'DigitalMarketingManager', fk: 'accountantId', one: true },
    attachments: { model: 'DigitalMarketingTaskAttachment', fk: 'logId' },
  },
  DigitalMarketingTaskAttachment: {
    log: { model: 'DigitalMarketingTaskLog', fk: 'logId', one: true },
  },
  DigitalMarketingAd: {
    attachments: { model: 'DigitalMarketingAdAttachment', fk: 'adId' },
  },
  DigitalMarketingAdAttachment: {
    ad: { model: 'DigitalMarketingAd', fk: 'adId', one: true },
  },
  DigitalMarketingOpenTask: {
    entries: { model: 'DigitalMarketingOpenTaskEntry', fk: 'taskId' },
    attachments: { model: 'DigitalMarketingOpenTaskAttachment', fk: 'taskId' },
  },
  DigitalMarketingOpenTaskEntry: {
    task: { model: 'DigitalMarketingOpenTask', fk: 'taskId', one: true },
    attachments: { model: 'DigitalMarketingOpenTaskAttachment', fk: 'entryId' },
  },
  DigitalMarketingOpenTaskAttachment: {
    task: { model: 'DigitalMarketingOpenTask', fk: 'taskId', one: true },
    entry: { model: 'DigitalMarketingOpenTaskEntry', fk: 'entryId', one: true },
  },
  HumanResourcesShift: { members: { model: 'HumanResourcesMember', fk: 'shiftId' } },
  HumanResourcesMember: {
    shift: { model: 'HumanResourcesShift', fk: 'shiftId', one: true },
    tasks: { model: 'HumanResourcesTask', fk: 'assignedToId' },
    salaryComponents: { model: 'HumanResourcesSalaryComponent', fk: 'memberId' },
    attendance: { model: 'HumanResourcesAttendance', fk: 'memberId' },
    leaves: { model: 'HumanResourcesLeave', fk: 'memberId' },
    salarySlips: { model: 'HumanResourcesSalarySlip', fk: 'memberId' },
    salaryTemplate: { model: 'HumanResourcesSalaryTemplate', fk: 'salaryTemplateId', one: true },
    memberDocuments: { model: 'HumanResourcesMemberDocument', fk: 'memberId' },
    assets: { model: 'HumanResourcesAsset', fk: 'memberId' },
  },
  HumanResourcesDocumentType: {
    documents: { model: 'HumanResourcesMemberDocument', fk: 'documentTypeId' },
  },
  HumanResourcesMemberDocument: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
    documentType: { model: 'HumanResourcesDocumentType', fk: 'documentTypeId', one: true },
  },
  HumanResourcesExpenseCategory: {
    expenses: { model: 'HumanResourcesExpense', fk: 'categoryId' },
  },
  HumanResourcesExpense: {
    categoryRef: { model: 'HumanResourcesExpenseCategory', fk: 'categoryId', one: true },
  },
  HumanResourcesAssetType: {
    assets: { model: 'HumanResourcesAsset', fk: 'assetTypeId' },
    positionAssets: { model: 'HumanResourcesPositionAsset', fk: 'assetTypeId' },
  },
  HumanResourcesAsset: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
    assetType: { model: 'HumanResourcesAssetType', fk: 'assetTypeId', one: true },
  },
  HumanResourcesPositionAsset: {
    orgPosition: { model: 'OrgChartPosition', fk: 'orgPositionId', one: true },
    assetType: { model: 'HumanResourcesAssetType', fk: 'assetTypeId', one: true },
  },
  HumanResourcesCleaningTask: {
    checks: { model: 'HumanResourcesCleaningCheck', fk: 'taskId' },
  },
  HumanResourcesCleaningCheck: {
    task: { model: 'HumanResourcesCleaningTask', fk: 'taskId', one: true },
  },
  OrgChartPosition: {
    reportsTo: { model: 'OrgChartPosition', fk: 'reportsToId', one: true },
    reports: { model: 'OrgChartPosition', fk: 'reportsToId' },
    positionAssets: { model: 'HumanResourcesPositionAsset', fk: 'orgPositionId' },
  },
  HumanResourcesTask: {
    assignedTo: { model: 'HumanResourcesMember', fk: 'assignedToId', one: true },
    logs: { model: 'HumanResourcesTaskLog', fk: 'taskId' },
  },
  HumanResourcesTaskLog: {
    task: { model: 'HumanResourcesTask', fk: 'taskId', one: true },
  },
  HumanResourcesSalaryComponent: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
    template: { model: 'HumanResourcesSalaryTemplate', fk: 'templateId', one: true },
  },
  HumanResourcesSalaryTemplate: {
    components: { model: 'HumanResourcesSalaryTemplateComponent', fk: 'templateId' },
    employees: { model: 'HumanResourcesMember', fk: 'salaryTemplateId' },
  },
  HumanResourcesSalaryTemplateComponent: {
    template: { model: 'HumanResourcesSalaryTemplate', fk: 'templateId', one: true },
  },
  HumanResourcesAttendance: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
  },
  HumanResourcesLeave: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
  },
  HumanResourcesSalarySlip: {
    member: { model: 'HumanResourcesMember', fk: 'memberId', one: true },
  },
  HumanResourcesInventoryItem: {
    transactions: { model: 'HumanResourcesInventoryTxn', fk: 'itemId' },
  },
  HumanResourcesInventoryTxn: {
    item: { model: 'HumanResourcesInventoryItem', fk: 'itemId', one: true },
  },
  HumanResourcesHiringPosition: {
    docs: { model: 'HumanResourcesPositionDoc', fk: 'positionId' },
    markdownDocs: { model: 'HumanResourcesHiringDoc', fk: 'positionId' },
  },
  HumanResourcesHiringDoc: {
    position: { model: 'HumanResourcesHiringPosition', fk: 'positionId', one: true },
  },
  HumanResourcesPositionDoc: {
    position: { model: 'HumanResourcesHiringPosition', fk: 'positionId', one: true },
  },
  ProductItem: {
    guide: { model: 'KypGuide', fk: 'productId' },
    rates: { model: 'VendorRate', fk: 'productId' },
    attachments: { model: 'ProductAttachment', fk: 'productId' },
  },
  ProductAttachment: {
    product: { model: 'ProductItem', fk: 'productId', one: true },
  },
  StockItem: {
    movements: { model: 'StockMovement', fk: 'itemId' },
    reservations: { model: 'StockReservation', fk: 'itemId' },
  },
  StockMovement: {
    item: { model: 'StockItem', fk: 'itemId', one: true },
  },
  KypGuide: {
    product: { model: 'ProductItem', fk: 'productId', one: true },
  },
  Vendor: {
    rates: { model: 'VendorRate', fk: 'vendorId' },
  },
  VendorRate: {
    vendor: { model: 'Vendor', fk: 'vendorId', one: true },
    product: { model: 'ProductItem', fk: 'productId', one: true },
  },
};

function serialize(v: any): any {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

function deserialize(model: string, row: Record<string, any>): Record<string, any> {
  if (!row) return row;
  const out: Record<string, any> = { ...row };
  for (const f of BOOL_FIELDS[model] || []) {
    if (f in out && out[f] !== null) out[f] = !!out[f];
  }
  for (const f of DATE_FIELDS[model] || []) {
    if (f in out && out[f] !== null && out[f] !== undefined) out[f] = new Date(out[f]);
  }
  for (const f of FLOAT_FIELDS[model] || []) {
    if (f in out && out[f] !== null) out[f] = Number(out[f]);
  }
  return out;
}

interface WhereOperand {
  equals?: any;
  not?: any;
  in?: any[];
  notIn?: any[];
  contains?: string;
  startsWith?: string;
  endsWith?: string;
  mode?: 'default' | 'insensitive';
  lt?: any;
  lte?: any;
  gt?: any;
  gte?: any;
  isNot?: any;
  is?: any;
}

// Quote an SQL identifier (column/table/alias), splitting on '.' so qualified
// names like "EstimateAssignment.id" are quoted per-part. SQLite reserves words
// such as `order`, so identifiers MUST be quoted.
function qid(s: string): string {
  return '"' + String(s).split('.').map((p) => p.replace(/"/g, '""')).join('"."') + '"';
}

function buildWhere(model: string, where: any): { sql: string; params: any[] } {
  if (!where || Object.keys(where).length === 0) return { sql: '1 = 1', params: [] };
  const clauses: string[] = [];
  const params: any[] = [];
  for (const [key, cond] of Object.entries(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') {
      const sub = Array.isArray(cond) ? cond : [cond];
      const parts = sub.map((c: any) => buildWhere(model, c));
      const joiner = key === 'OR' ? ' OR ' : ' AND ';
      const neg = key === 'NOT' ? 'NOT ' : '';
      clauses.push(`(${neg}(${parts.map((p) => p.sql).join(joiner)}))`);
      for (const p of parts) params.push(...p.params);
      continue;
    }
    const rel = RELATIONS[model]?.[key];
    if (rel) {
      const op: WhereOperand = cond as WhereOperand;
      if (op.isNot === null || op.is === null) {
        const exists = `EXISTS (SELECT 1 FROM ${qid(rel.model)} WHERE ${qid(rel.fk)} = ${rel.one ? `${qid(model)}.${qid(ID_FIELDS[model])}` : ''})`;
        clauses.push(op.isNot === null ? exists : `NOT ${exists}`);
      }
      continue;
    }
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      const op = cond as WhereOperand;
      for (const [opName, val] of Object.entries(op)) {
        if (val === undefined) continue;
        if (opName === 'equals') {
          if (val === null) clauses.push(`${qid(key)} IS NULL`);
          else { clauses.push(`${qid(key)} = ?`); params.push(serialize(val)); }
        } else if (opName === 'not') {
          if (val === null) clauses.push(`${qid(key)} IS NOT NULL`);
          else { clauses.push(`${qid(key)} != ?`); params.push(serialize(val)); }
        } else if (opName === 'in') {
          if (!val || val.length === 0) { clauses.push('1 = 0'); }
          else {
            const placeholders = val.map((x: any) => { params.push(serialize(x)); return '?'; }).join(',');
            clauses.push(`${qid(key)} IN (${placeholders})`);
          }
        } else if (opName === 'notIn') {
          if (!val || val.length === 0) { clauses.push('1 = 1'); }
          else {
            const placeholders = val.map((x: any) => { params.push(serialize(x)); return '?'; }).join(',');
            clauses.push(`${qid(key)} NOT IN (${placeholders})`);
          }
        } else if (opName === 'contains' || opName === 'startsWith' || opName === 'endsWith') {
          let pattern = String(val);
          if (opName === 'contains') pattern = `%${pattern}%`;
          else if (opName === 'startsWith') pattern = `${pattern}%`;
          else pattern = `%${pattern}`;
          if (op.mode === 'insensitive') {
            clauses.push(`LOWER(${qid(key)}) LIKE LOWER(?)`);
          } else {
            clauses.push(`${qid(key)} LIKE ?`);
          }
          params.push(pattern);
        } else if (['lt', 'lte', 'gt', 'gte'].includes(opName)) {
          const sym = { lt: '<', lte: '<=', gt: '>', gte: '>=' }[opName];
          clauses.push(`${qid(key)} ${sym} ?`);
          params.push(serialize(val));
        } else if (opName === 'isNot') {
          if (val === null) clauses.push(`${qid(key)} IS NOT NULL`);
          else { clauses.push(`${qid(key)} != ?`); params.push(serialize(val)); }
        } else if (opName === 'is') {
          if (val === null) clauses.push(`${qid(key)} IS NULL`);
          else { clauses.push(`${qid(key)} = ?`); params.push(serialize(val)); }
        }
      }
    } else {
      // Raw null must be IS NULL (= NULL is never true in SQL).
      if (cond === null) clauses.push(`${qid(key)} IS NULL`);
      else { clauses.push(`${qid(key)} = ?`); params.push(serialize(cond)); }
    }
  }
  return { sql: clauses.join(' AND '), params };
}

function buildOrderBy(orderBy: any): string {
  if (!orderBy) return '';
  const arr = Array.isArray(orderBy) ? orderBy : [orderBy];
  return arr
    .map((o: any) => {
      if (typeof o === 'string') return `${qid(o)} ASC`;
      const entries = Object.entries(o);
      if (entries.length === 0) return '';
      const [field, dir] = entries[0];
      return `${qid(field)} ${String(dir).toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`;
    })
    .filter(Boolean)
    .join(', ');
}

function buildSelect(model: string, select?: any): { sql: string; isSelect: boolean } {
  if (!select) return { sql: '*', isSelect: false };
  const cols = Object.entries(select)
    .filter(([, v]) => !!v)
    .map(([k]) => k);
  return { sql: cols.length ? cols.map(qid).join(', ') : '*', isSelect: true };
}

function buildData(model: string, data: any): { cols: string[]; params: any[] } {
  const cols: string[] = [];
  const params: any[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && 'increment' in v) {
      // atomic increment
      continue;
    }
    cols.push(k);
    params.push(serialize(v));
  }
  return { cols, params };
}

function buildSet(model: string, data: any): { sql: string; params: any[] } {
  const sets: string[] = [];
  const params: any[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && 'increment' in v) {
      sets.push(`${qid(k)} = ${qid(k)} + ?`);
      params.push(Number(v.increment));
      continue;
    }
    sets.push(`${qid(k)} = ?`);
    params.push(serialize(v));
  }
  return { sql: sets.join(', '), params };
}

function resolveUniqueWhere(model: string, where: any): { sql: string; params: any[] } {
  for (const [key, val] of Object.entries(where)) {
    if (val && typeof val === 'object' && !(val instanceof Date) && !Array.isArray(val)) {
      // compound unique key like source_sourceId
      const parts = Object.keys(val);
      if (parts.length === 2 && UNIQUE_FIELDS[model]?.length === 2) {
        const params: any[] = [];
        const clauses = parts.map((p) => { params.push(serialize((val as any)[p])); return `${qid(p)} = ?`; });
        return { sql: clauses.join(' AND '), params };
      }
    }
  }
  return buildWhere(model, where);
}

type Row = Record<string, any>;

/** Collapse map (founder decision 2026-11-12): legacy tables that BECAME
 *  core_* by rename keep their model names, so every call site works
 *  unchanged — only the physical table changes. Add the next pair here when
 *  it collapses (orders/floor, dues, ...). */
const TABLE_MAP: Record<string, string> = {
  TelecallerScoreEvent: 'core_credit',
  CoreAction: 'core_action',
  CoreActionEvent: 'core_action_event',
};

class D1Model {
  constructor(private db: D1DatabaseLike, private model: string) {}

  private table() {
    return qid(TABLE_MAP[this.model] ?? this.model);
  }

  async findMany(args: any = {}): Promise<Row[]> {
    const { sql: whereSql, params } = buildWhere(this.model, args.where);
    const select = buildSelect(this.model, args.select);
    let orderBy = buildOrderBy(args.orderBy);
    if (orderBy) orderBy = ` ORDER BY ${orderBy}`;
    const take = args.take !== undefined ? ` LIMIT ${Number(args.take)}` : '';
    const skip = args.skip !== undefined ? ` OFFSET ${Number(args.skip)}` : '';
    const query = `SELECT ${select.sql} FROM ${this.table()} WHERE ${whereSql}${orderBy}${take}${skip}`;
    const stmt = this.db.prepare(query).bind(...params);
    const { results } = await stmt.all<Row>();
    let rows = results.map((r) => deserialize(this.model, r));
    if (args.include) {
      rows = await this.attachIncludes(rows, args.include);
    }
    return rows;
  }

  private async attachIncludes(rows: Row[], include: any): Promise<Row[]> {
    if (!rows.length) return rows;
    for (const [relName, relArgs] of Object.entries(include)) {
      if (!relArgs) continue;
      const rel = RELATIONS[this.model]?.[relName];
      if (!rel) continue;
      const relArgsObj = (relArgs && typeof relArgs === 'object') ? relArgs as Record<string, any> : {};
      const fk = rel.fk;
      let parentKey: string;
      let childKey: string;
      if (rel.one) {
        // to-one relation: the parent row holds the foreign key (e.g.
        // EstimateAssignment.telecallerId). Match child PK against parent FK.
        parentKey = rel.fk;
        childKey = ID_FIELDS[rel.model];
      } else {
        // to-many relation: the child row holds the foreign key (e.g.
        // Estimate.comments -> Comment.estimateId). Match child FK to parent PK.
        parentKey = ID_FIELDS[this.model];
        childKey = rel.fk;
      }
      const ids = [...new Set(rows.map((r) => r[parentKey]).filter(Boolean))];
      if (!ids.length) continue;
      let orderBy = '';
      if (relArgsObj.orderBy) {
        const ob = buildOrderBy(relArgsObj.orderBy);
        if (ob) orderBy = ` ORDER BY ${ob}`;
      }
      const take = relArgsObj.take !== undefined ? ` LIMIT ${Number(relArgsObj.take)}` : '';
      const relRows: Row[] = [];
      // D1 caps bound SQL variables per statement (100). Batch the IN-clause
      // so large row sets (e.g. all Zoho estimates) don't exceed the limit.
      const BATCH = 90;
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        const placeholders = chunk.map(() => '?').join(',');
        const query = `SELECT * FROM ${qid(rel.model)} WHERE ${qid(childKey)} IN (${placeholders})${orderBy}${take}`;
        const { results } = await this.db.prepare(query).bind(...chunk).all<Row>();
        relRows.push(...results.map((r) => deserialize(rel.model, r)));
      }
      for (const row of rows) {
        const mine = relRows.filter((r) => r[childKey] === row[parentKey]);
        row[relName] = rel.one ? mine[0] ?? null : mine;
      }
    }
    return rows;
  }

  async findUnique(args: any = {}): Promise<Row | null> {
    const { sql, params } = resolveUniqueWhere(this.model, args.where);
    const query = `SELECT * FROM ${this.table()} WHERE ${sql} LIMIT 1`;
    const row = await this.db.prepare(query).bind(...params).first<Row>();
    let out = row ? deserialize(this.model, row) : null;
    if (out && args.include) {
      out = (await this.attachIncludes([out], args.include))[0];
    }
    return out;
  }

  async findFirst(args: any = {}): Promise<Row | null> {
    const rows = await this.findMany({ ...args, take: args.take ?? 1 });
    return rows[0] ?? null;
  }

  /**
   * The INSERT a caller composes into a log-first batch (P1-4). Returns the SQL,
   * params and the generated row id so the caller can build its entry first.
   */
  createStatement(args: any = {}): { sql: string; params: any[]; id: string } {
    const data: Record<string, any> = { ...args.data };
    if (!data.id && ID_FIELDS[this.model] === 'id') data.id = crypto.randomUUID();
    if (BOOL_FIELDS[this.model]?.includes('processed') && data.processed === undefined) data.processed = false;
    if (data.createdAt === undefined && DATE_FIELDS[this.model]?.includes('createdAt')) data.createdAt = new Date();
    if (data.updatedAt === undefined && DATE_FIELDS[this.model]?.includes('updatedAt')) data.updatedAt = new Date();
    const { cols, params } = buildData(this.model, data);
    const placeholders = cols.map(() => '?').join(', ');
    return {
      sql: `INSERT INTO ${this.table()} (${cols.map(qid).join(', ')}) VALUES (${placeholders})`,
      params,
      id: String(data[ID_FIELDS[this.model]] ?? ''),
    };
  }

  async create(args: any = {}): Promise<Row> {
    const { sql, params, id } = this.createStatement(args);
    await this.db.prepare(sql).bind(...params).run();
    const sel = await this.db.prepare(`SELECT * FROM ${this.table()} WHERE ${qid(ID_FIELDS[this.model])} = ?`).bind(id).first<Row>();
    return deserialize(this.model, sel as Row);
  }

  async createMany(args: any = {}): Promise<{ count: number }> {
    const rows = args.data || [];
    if (!rows.length) return { count: 0 };
    const placeholders = rows.map((r: any) => `(${Object.keys(r).map(() => '?').join(', ')})`).join(', ');
    const cols = Object.keys(rows[0]);
    const params: any[] = [];
    for (const r of rows) {
      for (const c of cols) params.push(serialize(r[c]));
    }
    // Prisma's skipDuplicates ignores any unique violation; a bare
    // ON CONFLICT DO NOTHING covers composite and multi-unique tables.
    const conflict = args.skipDuplicates ? ' ON CONFLICT DO NOTHING' : '';
    const query = `INSERT INTO ${this.table()} (${cols.map(qid).join(', ')}) VALUES ${placeholders}${conflict}`;
    const { meta } = await this.db.prepare(query).bind(...params).run();
    return { count: meta.changes };
  }

  async createManyAndReturn(args: any = {}): Promise<Row[]> {
    const rows = args.data || [];
    if (!rows.length) return [];
    const model = this.model;
    const now = new Date().toISOString();
    const enriched = rows.map((r: any) => {
      const d = { ...r };
      if (!d.id && ID_FIELDS[model] === 'id') d.id = crypto.randomUUID();
      if (d.createdAt === undefined && DATE_FIELDS[model]?.includes('createdAt')) d.createdAt = new Date();
      return d;
    });
    const cols: string[] = [...new Set(enriched.flatMap((r: any) => Object.keys(r)))] as string[];
    const placeholders = enriched.map((r: any) => `(${cols.map((c) => '?').join(', ')})`).join(', ');
    const params: any[] = [];
    for (const r of enriched as any[]) {
      for (const c of cols) params.push(serialize((r as any)[c]));
    }
    const conflict = args.skipDuplicates ? ' ON CONFLICT DO NOTHING' : '';
    const query = `INSERT INTO ${this.table()} (${cols.map(qid).join(', ')}) VALUES ${placeholders}${conflict}`;
    await this.db.prepare(query).bind(...params).run();
    const ids = enriched.map((r: any) => r[ID_FIELDS[model]]).filter(Boolean);
    if (!ids.length) return [];
    const placeholders2 = ids.map(() => '?').join(',');
    const { results } = await this.db.prepare(`SELECT * FROM ${this.table()} WHERE ${qid(ID_FIELDS[model])} IN (${placeholders2})`).bind(...ids).all<Row>();
    return results.map((r) => deserialize(model, r));
  }

  async update(args: any = {}): Promise<Row> {
    const where = args.where || {};
    const { sql, params: whereParams } = resolveUniqueWhere(this.model, where);
    const data: Record<string, any> = { ...args.data };
    if (DATE_FIELDS[this.model]?.includes('updatedAt') && data.updatedAt === undefined) data.updatedAt = new Date();
    const { sql: setSql, params: setParams } = buildSet(this.model, data);
    if (!setSql) throw new Error('update requires data');
    const query = `UPDATE ${this.table()} SET ${setSql} WHERE ${sql}`;
    await this.db.prepare(query).bind(...setParams, ...whereParams).run();
    const { results } = await this.db.prepare(`SELECT * FROM ${this.table()} WHERE ${sql}`).bind(...whereParams).all<Row>();
    return deserialize(this.model, results[0] as Row);
  }

  /**
   * The UPDATE a caller composes into a log-first batch (P1-4). Returns SQL +
   * params instead of running them: the caller (shared/commit.ts) prepends the
   * audit row and commits both in ONE db.batch. Keeping the log writer out of
   * this file is deliberate: the shim also carries `$transaction`, which the
   * core-audit guard forbids beside an audit writer.
   */
  updateStatement(args: any = {}): { sql: string; params: any[] } {
    const where = args.where || {};
    const { sql, params: whereParams } = resolveUniqueWhere(this.model, where);
    const data: Record<string, any> = { ...args.data };
    if (DATE_FIELDS[this.model]?.includes('updatedAt') && data.updatedAt === undefined) data.updatedAt = new Date();
    const { sql: setSql, params: setParams } = buildSet(this.model, data);
    if (!setSql) throw new Error('updateStatement requires data');
    return { sql: `UPDATE ${this.table()} SET ${setSql} WHERE ${sql}`, params: [...setParams, ...whereParams] };
  }

  async updateMany(args: any = {}): Promise<{ count: number }> {
    const { sql, params: whereParams } = buildWhere(this.model, args.where);
    const data: Record<string, any> = { ...args.data };
    if (DATE_FIELDS[this.model]?.includes('updatedAt') && data.updatedAt === undefined) data.updatedAt = new Date();
    const { sql: setSql, params: setParams } = buildSet(this.model, data);
    if (!setSql) return { count: 0 };
    const query = `UPDATE ${this.table()} SET ${setSql} WHERE ${sql}`;
    const { meta } = await this.db.prepare(query).bind(...setParams, ...whereParams).run();
    return { count: meta.changes };
  }

  async delete(args: any = {}): Promise<Row | null> {
    const { sql, params } = resolveUniqueWhere(this.model, args.where);
    const sel = await this.db.prepare(`SELECT * FROM ${this.table()} WHERE ${sql} LIMIT 1`).bind(...params).first<Row>();
    await this.db.prepare(`DELETE FROM ${this.table()} WHERE ${sql}`).bind(...params).run();
    return sel ? deserialize(this.model, sel) : null;
  }

  /** The DELETE a caller composes into a batch (see createStatement). */
  deleteManyStatement(args: any = {}): { sql: string; params: any[] } {
    const { sql, params } = buildWhere(this.model, args.where);
    return { sql: `DELETE FROM ${this.table()} WHERE ${sql}`, params };
  }

  async deleteMany(args: any = {}): Promise<{ count: number }> {
    const { sql, params } = this.deleteManyStatement(args);
    const { meta } = await this.db.prepare(sql).bind(...params).run();
    return { count: meta.changes };
  }

  async count(args: any = {}): Promise<number> {
    const { sql, params } = buildWhere(this.model, args.where);
    const query = `SELECT COUNT(*) as c FROM ${this.table()} WHERE ${sql}`;
    const row = await this.db.prepare(query).bind(...params).first<{ c: number }>();
    return Number(row?.c ?? 0);
  }

  async upsert(args: any = {}): Promise<Row> {
    const existing = await this.findUnique({ where: args.where });
    if (existing) {
      return this.update({ where: args.where, data: args.update });
    }
    const createData = { ...args.create };
    const whereData: any = {};
    for (const [key, val] of Object.entries(args.where)) {
      if (val && typeof val === 'object' && !(val instanceof Date) && !Array.isArray(val)) {
        Object.assign(whereData, val);
      } else if (!(key in createData)) {
        whereData[key] = val;
      }
    }
    const data = { ...createData, ...whereData };
    return this.create({ data });
  }

  async groupBy(args: any = {}): Promise<Row[]> {
    const by = args.by || [];
    const selectParts = by.map(qid);
    const aggParts: { alias: string; sql: string }[] = [];
    const counts: Record<string, string> = args._count || {};
    for (const field of Object.keys(counts)) {
      const col = field === '_all' ? '*' : field;
      const alias = `_count_${field}`;
      aggParts.push({ alias, sql: `COUNT(${col === '*' ? '*' : qid(col)}) AS ${alias}` });
    }
    const avgs = args._avg || {};
    for (const field of Object.keys(avgs)) {
      const alias = `_avg_${field}`;
      aggParts.push({ alias, sql: `AVG(${qid(field)}) AS ${alias}` });
    }
    const maxs = args._max || {};
    for (const field of Object.keys(maxs)) {
      const alias = `_max_${field}`;
      aggParts.push({ alias, sql: `MAX(${qid(field)}) AS ${alias}` });
    }
    const { sql: whereSql, params } = buildWhere(this.model, args.where);
    let orderBy = '';
    if (args.orderBy) {
      const obArr = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy];
      const parts: string[] = [];
      for (const o of obArr) {
        const [k, v] = Object.entries(o)[0];
        if (k === '_count') {
          const [f, dir] = Object.entries(v as any)[0];
          // Prisma orders by the count of a field; when only `_all` was counted
          // (COUNT(*) per group), the field count equals the row count — fall
          // back to the _all alias so the ORDER BY references a real column.
          let alias = `_count_${f}`;
          if (!Object.prototype.hasOwnProperty.call(counts, f) && counts['_all'] !== undefined) {
            alias = '_count__all';
          }
          parts.push(`${alias} ${String(dir).toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`);
        } else {
          parts.push(`${qid(k)} ${String(v).toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`);
        }
      }
      orderBy = ` ORDER BY ${parts.join(', ')}`;
    }
    const take = args.take !== undefined ? ` LIMIT ${Number(args.take)}` : '';
    const query = `SELECT ${[...selectParts, ...aggParts.map((a) => a.sql)].join(', ')} FROM ${this.table()} WHERE ${whereSql} GROUP BY ${by.map(qid).join(', ')}${orderBy}${take}`;
    const { results } = await this.db.prepare(query).bind(...params).all<Row>();
    return results.map((r) => {
      const out: Record<string, any> = {};
      for (const b of by) out[b] = r[b];
      if (Object.keys(counts).length) out._count = {};
      for (const field of Object.keys(counts)) {
        (out._count as any)[field] = r[`_count_${field}`];
      }
      if (Object.keys(avgs).length) out._avg = {};
      for (const field of Object.keys(avgs)) {
        (out._avg as any)[field] = r[`_avg_${field}`];
      }
      if (Object.keys(maxs).length) out._max = {};
      for (const field of Object.keys(maxs)) {
        (out._max as any)[field] = r[`_max_${field}`];
      }
      return deserialize(this.model, out);
    });
  }
}

export class D1PrismaClient {
  constructor(private db: D1DatabaseLike) {}

  private model(name: string): D1Model {
    return new D1Model(this.db, name);
  }

  get contact() { return this.model('Contact'); }
  get message() { return this.model('Message'); }
  get outboundIntent() { return this.model('OutboundIntent'); }
  get email() { return this.model('Email'); }
  get digest() { return this.model('Digest'); }
  get task() { return this.model('Task'); }
  get chatPendingItem() { return this.model('ChatPendingItem'); }
  get chatNote() { return this.model('ChatNote'); }
  get founderNote() { return this.model('FounderNote'); }
  get estimate() { return this.model('Estimate'); }
  get enquiry() { return this.model('Enquiry'); }
  get enquiryComment() { return this.model('EnquiryComment'); }
  get leadFollowup() { return this.model('LeadFollowup'); }
  get soAttachment() { return this.model('SoAttachment'); }
  // CRM points ledger + manual-action layer (tables created by migrations
  // 0021/0022 — the getters were missing, so ledger writes and manager actions
  // silently failed on the Worker; restored here).
  get departmentScoreEvent() { return this.model('DepartmentScoreEvent'); }
  get crmOrderAction() { return this.model('CrmOrderAction'); }
  // CRM order workflow (migration 0097): SO rows, line items, audit.
  get crmSalesOrder() { return this.model('CrmSalesOrder'); }
  get crmSoItem() { return this.model('CrmSoItem'); }
  get crmScheduleEvent() { return this.model('CrmScheduleEvent'); }
  get crmDispatchProof() { return this.model('CrmDispatchProof'); }
  get crmDispatchInvoice() { return this.model('CrmDispatchInvoice'); }
  get crmIrpSigningKey() { return this.model('CrmIrpSigningKey'); }
  get comment() { return this.model('Comment'); }
  get classification() { return this.model('Classification'); }
  get auditLog() { return this.model('AuditLog'); }
  get brainContext() { return this.model('BrainContext'); }
  get automation() { return this.model('Automation'); }
  get automationRun() { return this.model('AutomationRun'); }
  get priceQuote() { return this.model('PriceQuote'); }
  get setting() { return this.model('Setting'); }
  get salesHoliday() { return this.model('SalesHoliday'); }
  get marketingCampaign() { return this.model('MarketingCampaign'); }
  get marketingLead() { return this.model('MarketingLead'); }
  get marketingCampaignRun() { return this.model('MarketingCampaignRun'); }
  get token() { return this.model('Token'); }
  get telecaller() { return this.model('Telecaller'); }
  get estimateAssignment() { return this.model('EstimateAssignment'); }
  get telecallerScoreEvent() { return this.model('TelecallerScoreEvent'); }
  // ERP core (migrations 0125/0126). Editable shim — not part of the lock.
  get coreEmployee() { return this.model('CoreEmployee'); }
  get coreEmpPosition() { return this.model('CoreEmpPosition'); }
  get coreEmpDept() { return this.model('CoreEmpDept'); }
  get coreEmpRegion() { return this.model('CoreEmpRegion'); }
  get coreRegion() { return this.model('CoreRegion'); }
  get corePosition() { return this.model('CorePosition'); }
  get coreDepartment() { return this.model('CoreDepartment'); }
  get coreUserLink() { return this.model('CoreUserLink'); }
  get coreAction() { return this.model('CoreAction'); }
  get coreActionEvent() { return this.model('CoreActionEvent'); }
  get coreAuditEvent() { return this.model('CoreAuditEvent'); }
  get coreCustomer() { return this.model('CoreCustomer'); }
  get coreSale() { return this.model('CoreSale'); }
  get coreEnquiry() { return this.model('CoreEnquiry'); }
  get coreCredit() { return this.model('CoreCredit'); }
  get coreSalesOrder() { return this.model('CoreSalesOrder'); }
  get coreSoLine() { return this.model('CoreSoLine'); }
  // Sales → Quotation (mig 0222) — model name = table name.
  get coreQuote() { return this.model('core_quote'); }
  get coreQuoteItem() { return this.model('core_quote_item'); }
  get coreQuoteComment() { return this.model('core_quote_comment'); }
  get coreQuoteSoLink() { return this.model('core_quote_so_link'); }
  get coreQuoteAttachment() { return this.model('core_quote_attachment'); }
  get coreQuoteDelegation() { return this.model('core_quote_delegation'); }
  get coreQuoteDelegationEvent() { return this.model('core_quote_delegation_event'); }
  get coreStageEvent() { return this.model('CoreStageEvent'); }
  get coreDispatchProof() { return this.model('CoreDispatchProof'); }
  get coreAttachment() { return this.model('CoreAttachment'); }
  get coreStockEntry() { return this.model('CoreStockEntry'); }
  get coreReservation() { return this.model('CoreReservation'); }
  get coreWarehouse() { return this.model('CoreWarehouse'); }
  get coreReceipt() { return this.model('CoreReceipt'); }
  get corePromise() { return this.model('CorePromise'); }
  get coreLead() { return this.model('CoreLead'); }
  get hlpDashboard() { return this.model('HlpDashboard'); }
  get hlpWidget() { return this.model('HlpWidget'); }
  get coreSeries() { return this.model('CoreSeries'); }
  get waTask() { return this.model('WaTask'); }
  get messageLineage() { return this.model('MessageLineage'); }
  get waTaskHistory() { return this.model('WaTaskHistory'); }
  get waAction() { return this.model('WaAction'); }
  get overrideLog() { return this.model('OverrideLog'); }
  // Accounts automation (migration 0030).
  get accountant() { return this.model('Accountant'); }
  get accountsTaskTemplate() { return this.model('AccountsTaskTemplate'); }
  get accountsTaskLog() { return this.model('AccountsTaskLog'); }
  get accountsTaskAttachment() { return this.model('AccountsTaskAttachment'); }
  // Digital Marketing automation (single manager).
  get digitalMarketingManager() { return this.model('DigitalMarketingManager'); }
  get digitalMarketingTaskTemplate() { return this.model('DigitalMarketingTaskTemplate'); }
  get digitalMarketingTaskLog() { return this.model('DigitalMarketingTaskLog'); }
  get digitalMarketingTaskAttachment() { return this.model('DigitalMarketingTaskAttachment'); }
  get digitalMarketingAd() { return this.model('DigitalMarketingAd'); }
  get digitalMarketingAdAttachment() { return this.model('DigitalMarketingAdAttachment'); }
  get digitalMarketingOpenTask() { return this.model('DigitalMarketingOpenTask'); }
  get digitalMarketingOpenTaskEntry() { return this.model('DigitalMarketingOpenTaskEntry'); }
  get digitalMarketingOpenTaskAttachment() { return this.model('DigitalMarketingOpenTaskAttachment'); }
  // Human Resources (ad-hoc tasks + fixed/variable expenses).
  get humanResourcesMember() { return this.model('HumanResourcesMember'); }
  get humanResourcesShift() { return this.model('HumanResourcesShift'); }
  get humanResourcesTask() { return this.model('HumanResourcesTask'); }
  get humanResourcesExpense() { return this.model('HumanResourcesExpense'); }
  get humanResourcesFundTxn() { return this.model('HumanResourcesFundTxn'); }
  get humanResourcesSalaryComponent() { return this.model('HumanResourcesSalaryComponent'); }
  get humanResourcesSalaryTemplate() { return this.model('HumanResourcesSalaryTemplate'); }
  get humanResourcesSalaryTemplateComponent() { return this.model('HumanResourcesSalaryTemplateComponent'); }
  get humanResourcesAttendance() { return this.model('HumanResourcesAttendance'); }
  get humanResourcesLeave() { return this.model('HumanResourcesLeave'); }
  get humanResourcesHoliday() { return this.model('HumanResourcesHoliday'); }
  get humanResourcesPolicy() { return this.model('HumanResourcesPolicy'); }
  get humanResourcesLeaveType() { return this.model('HumanResourcesLeaveType'); }
  get humanResourcesSalarySlip() { return this.model('HumanResourcesSalarySlip'); }
  get humanResourcesInventoryItem() { return this.model('HumanResourcesInventoryItem'); }
  get humanResourcesInventoryTxn() { return this.model('HumanResourcesInventoryTxn'); }
  get humanResourcesHiringPosition() { return this.model('HumanResourcesHiringPosition'); }
  get attendanceSite() { return this.model('AttendanceSite'); }
  get attendanceQr() { return this.model('AttendanceQr'); }
  get attendancePairingCode() { return this.model('AttendancePairingCode'); }
  get attendanceDevice() { return this.model('AttendanceDevice'); }
  get attendancePunch() { return this.model('AttendancePunch'); }
  get attendanceQueueOutbox() { return this.model('AttendanceQueueOutbox'); }
  get attendanceQueueEvent() { return this.model('AttendanceQueueEvent'); }
  get fieldPairingCode() { return this.model('FieldPairingCode'); }
  get fieldDevice() { return this.model('FieldDevice'); }
  get fieldStaffPosting() { return this.model('FieldStaffPosting'); }
  get fieldExpenseReport() { return this.model('FieldExpenseReport'); }
  get fieldExpenseReceipt() { return this.model('FieldExpenseReceipt'); }
  get fieldVisitAttachment() { return this.model('FieldVisitAttachment'); }
  get humanResourcesPositionDoc() { return this.model('HumanResourcesPositionDoc'); }
  get humanResourcesHiringDoc() { return this.model('HumanResourcesHiringDoc'); }
  get humanResourcesDocumentType() { return this.model('HumanResourcesDocumentType'); }
  get humanResourcesMemberDocument() { return this.model('HumanResourcesMemberDocument'); }
  get humanResourcesExpenseCategory() { return this.model('HumanResourcesExpenseCategory'); }
  get humanResourcesInventoryCategory() { return this.model('HumanResourcesInventoryCategory'); }
  get humanResourcesAssetType() { return this.model('HumanResourcesAssetType'); }
  get humanResourcesAsset() { return this.model('HumanResourcesAsset'); }
  get humanResourcesPositionAsset() { return this.model('HumanResourcesPositionAsset'); }
  get humanResourcesUtilityContact() { return this.model('HumanResourcesUtilityContact'); }
  get humanResourcesCleaningTask() { return this.model('HumanResourcesCleaningTask'); }
  get humanResourcesCleaningCheck() { return this.model('HumanResourcesCleaningCheck'); }
  /** Sales region catalog (mig 0257 renamed the legacy HR-named table). */
  get salesRegion() { return this.model('SalesRegion'); }
  /** Sales business units (migration 0244). */
  get salesOrganization() { return this.model('SalesOrganization'); }
  get orgChartPosition() { return this.model('OrgChartPosition'); }
  get humanResourcesTaskLog() { return this.model('HumanResourcesTaskLog'); }
  // Product Line master (migration 0046).
  get productItem() { return this.model('ProductItem'); }
  get kypGuide() { return this.model('KypGuide'); }
  get productAttachment() { return this.model('ProductAttachment'); }
  get vendor() { return this.model('Vendor'); }
  get vendorRate() { return this.model('VendorRate'); }
  /** Sales Rate + procurement change requests (migration 0245). */
  get sellingRate() { return this.model('SellingRate'); }
  get priceRequest() { return this.model('PriceRequest'); }
  // Stock automation (migration 0111, manual inventory).
  get stockItem() { return this.model('StockItem'); }
  get stockLocation() { return this.model('StockLocation'); }
  get stockReservation() { return this.model('StockReservation'); }
  get stockMovement() { return this.model('StockMovement'); }
  // LinkedIn daily drafts (migration 0051).
  get linkedinPost() { return this.model('LinkedinPost'); }
  // Debtors Tracker (migration 0069).
  get debtorInvoice() { return this.model('DebtorInvoice'); }
  get debtorInvoiceAttachment() { return this.model('DebtorInvoiceAttachment'); }
  // Dated sheet-received deltas (migration 0162) — as-of history.
  get debtorInvoiceReceivedEvent() { return this.model('DebtorInvoiceReceivedEvent'); }
  get dispatchCashEntry() { return this.model('DispatchCashEntry'); }
  get paymentCollection() { return this.model('PaymentCollection'); }
  get paymentCustomer() { return this.model('PaymentCustomer'); }
  get paymentReminder() { return this.model('PaymentReminder'); }
  // Dated CRM remark log (migration 0085) — append-only history.
  get paymentCustomerRemark() { return this.model('PaymentCustomerRemark'); }
  get debtorsExportEvent() { return this.model('DebtorsExportEvent'); }
  get debtorsTopPick() { return this.model('DebtorsTopPick'); }
  // Manual connected-call log (TEMPORARY migration 0102).
  get manualCallLog() { return this.model('ManualCallLog'); }
  // Android call recording devices + events (migration 0107).
  get deviceRegistration() { return this.model('DeviceRegistration'); }
  get devicePairCode() { return this.model('DevicePairCode'); }
  get deviceCall() { return this.model('DeviceCall'); }

  $on() {}
  $disconnect() {}

  /**
   * Run many prepared statements in a SINGLE D1 network round-trip.
   * Each entry: { sql: string, params?: any[] }. Returns D1 result metas.
   * This is the key to cutting latency: N statements that would cost N
   * sequential round-trips now cost one. Used by the absentee-cover engine to
   * redistribute an absent agent's whole pipeline in one shot.
   */
  async batch(statements: { sql: string; params?: any[] }[]): Promise<any[]> {
    const prepared = statements.map((s) => this.db.prepare(s.sql).bind(...(s.params || [])));
    return this.db.batch(prepared);
  }

  /** D1 has no interactive transactions; run the batch sequentially in order. */
  async $transaction(queries: any[] | any): Promise<any> {
    const list = Array.isArray(queries) ? queries : [queries];
    const results: any[] = [];
    for (const q of list) {
      if (q && typeof q.then === 'function') results.push(await q);
      else results.push(q);
    }
    return Array.isArray(queries) ? results : results[0];
  }

  async $queryRawUnsafe<T = any>(query: string, ...values: any[]): Promise<T[]> {
    const { sql, params } = this.translateRaw(query, values);
    const { results } = await this.db.prepare(sql).bind(...params).all<Row>();
    return results as T[];
  }

  async $executeRawUnsafe(query: string, ...values: any[]): Promise<number> {
    const { sql, params } = this.translateRaw(query, values);
    const { meta } = await this.db.prepare(sql).bind(...params).run();
    return meta.changes;
  }

  async $queryRaw<T = any>(strings: TemplateStringsArray, ...values: any[]): Promise<T[]> {
    const sql = strings.reduce((acc, s, i) => acc + s + (i < values.length ? '?' : ''), '');
    const { sql: translated, params } = this.translateRaw(sql, values);
    const { results } = await this.db.prepare(translated).bind(...params).all<Row>();
    return results as T[];
  }

  async $executeRaw(strings: TemplateStringsArray, ...values: any[]): Promise<number> {
    const sql = strings.reduce((acc, s, i) => acc + s + (i < values.length ? '?' : ''), '');
    const { sql: translated, params } = this.translateRaw(sql, values);
    const { meta } = await this.db.prepare(translated).bind(...params).run();
    return meta.changes;
  }

  private translateRaw(query: string, values: any[]): { sql: string; params: any[] } {
    let sql = query;
    let params = values;
    if (sql.includes('pgvector') || sql.includes('embedding') || sql.includes('<=>') || sql.includes('vector')) {
      // pgvector paths are not supported on D1. Return an empty result set for
      // semantic queries and no-op for embedding maintenance writes.
      if (/SELECT/i.test(sql) && /embedding|<=>|vector/i.test(sql)) {
        return { sql: 'SELECT 1 WHERE 1 = 0', params: [] };
      }
      if (/UPDATE\s+"BrainContext"/i.test(sql) && /embedding/i.test(sql)) {
        return { sql: 'SELECT 1 WHERE 1 = 0', params: [] };
      }
      if (/INSERT/i.test(sql) && /embedding/i.test(sql)) {
        // Strip embedding column/values from the ON CONFLICT upsert.
        sql = sql.replace(/,\s*"embedding"\s*=[^,]*?END/gi, '');
        sql = sql.replace(/,\s*"embedding"\s*,\s*NULL/gi, '');
        sql = sql.replace(/,\s*"embedding"\s*=\s*EXCLUDED\.\w+/gi, '');
      }
    }
    sql = sql.replace(/NOW\(\)/gi, `datetime('now')`);
    sql = sql.replace(/CAST\(\$1 AS vector\)/gi, '?');
    sql = sql.replace(/ILIKE/gi, 'LIKE');
    if (sql.includes('$1') || sql.includes('$2') || sql.includes('$3')) {
      let i = 1;
      sql = sql.replace(/\$(\d+)/g, () => `?${i++}`);
    }
    params = params.map((v: any) => (v instanceof Date ? v.toISOString() : v));
    return { sql, params };
  }
}

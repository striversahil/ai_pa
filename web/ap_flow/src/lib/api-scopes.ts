export const API_SCOPES = [
  "read",
  "leads:write",
  "inbox:write",
  "whatsapp:send",
  "whatsapp:manage",
  "campaigns:write",
  "email:write",
  "ads:write",
  "sources:manage",
  "webhooks:manage",
  "schedules:manage",
  "admin",
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

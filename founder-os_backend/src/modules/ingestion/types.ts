// Staged delivery and retry records.
export interface IngestRow {
  id: string;
  source: string;
  instanceKey: string;
  eventType: string;
  externalEventId: string | null;
  deliveryMode: string;
  status: string;
  rawPayload: string;
  headersJson: string;
  normalizedJson: string;
  coreRefId: string;
  retryCount: number;
  errorLog: string;
  receivedAt: string;
  processedAt: string | null;
}

/** The gateway owns the SQL shape; ingestion reuses the same minimal port. */
export type { SqlDb, SqlStatement } from '../integrations/gateway/types';

export interface IngestInsert {
  source: string;
  instanceKey: string;
  eventType: string;
  externalEventId: string | null;
  deliveryMode: string;
  rawPayload: string;
  headersJson: string;
}

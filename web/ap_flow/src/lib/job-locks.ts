import { randomUUID } from "node:crypto";
import { execute } from "./db";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/**
 * Single-flight guard for cron work. A lease means two overlapping cron
 * invocations (or an `after()` slice racing the cron) never process the same
 * queue twice. Returns null when the lock is already held.
 */
export async function withJobLock<T>(
  name: string,
  ttlSeconds: number,
  work: () => Promise<T>
): Promise<T | null> {
  const token = randomUUID();
  const claimed = await execute(
    "INSERT INTO job_locks (name, token, lease_expires_at, updated_at) VALUES ($1,$2,strftime('%Y-%m-%dT%H:%M:%fZ','now','+" +
      Math.max(1, Math.round(ttlSeconds)) +
      " seconds')," +
      NOW +
      ") ON CONFLICT (name) DO UPDATE SET token = excluded.token, lease_expires_at = excluded.lease_expires_at, updated_at = excluded.updated_at WHERE job_locks.lease_expires_at < " +
      NOW,
    [name, token]
  );
  if (claimed === 0) return null;
  try {
    return await work();
  } finally {
    await execute("DELETE FROM job_locks WHERE name = $1 AND token = $2", [name, token]);
  }
}

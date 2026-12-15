import { randomUUID } from "node:crypto";
import { hashPassword } from "./password";
import { envValue } from "./env";
import type { D1Database } from "./d1";

/**
 * First-run bootstrap only: create the single admin user when the workspace is empty.
 * Nothing else is created. There is no demo content in this application.
 */
export async function bootstrapAdmin(db: D1Database): Promise<void> {
  const email = envValue("ADMIN_EMAIL");
  const password = envValue("ADMIN_PASSWORD");
  if (!email || !password) {
    console.error(
      "[bootstrap] ADMIN_EMAIL and ADMIN_PASSWORD must be set before the first request."
    );
    return;
  }
  await db
    .prepare("INSERT OR IGNORE INTO users (id, email, name, password_hash, role) VALUES (?,?,?,?,?)")
    .bind(randomUUID(), email.trim().toLowerCase(), "Admin", hashPassword(password), "admin")
    .run();
}

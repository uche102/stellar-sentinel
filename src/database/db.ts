import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;

/**
 * Postgres is OPTIONAL. Without DATABASE_URL the indexer runs in-memory:
 * checkpoints live in RAM and normalized events are logged to stdout
 * (handy for a zero-config Render deploy / demos). Set DATABASE_URL to
 * make events + checkpoints persistent.
 */
export const hasDatabase = Boolean(connectionString);

export const db: Pool | null =
  hasDatabase && connectionString ? new Pool({ connectionString }) : null;

export async function testDatabaseConnection() {
  if (!db) {
    return { current_time: "n/a (in-memory mode)" };
  }
  const result = await db.query("SELECT NOW() AS current_time");

  return result.rows[0];
}

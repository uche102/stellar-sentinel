import { db } from "./db.js";

// In-memory fallback checkpoints (no DATABASE_URL mode). Lost on restart —
// the indexer then re-processes the last ~100 ledgers, which is safe
// because event inserts are idempotent (ON CONFLICT DO NOTHING) and, in
// this mode, events only go to stdout anyway.
const memoryCheckpoints = new Map<string, number>();

export async function getLastProcessedLedger(
  network: string
): Promise<number | null> {
  if (!db) {
    return memoryCheckpoints.get(network) ?? null;
  }

  const result = await db.query(
    `
    SELECT last_processed_ledger
    FROM indexer_state
    WHERE network = $1
    `,
    [network]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return Number(result.rows[0].last_processed_ledger);
}

export async function updateLastProcessedLedger(
  network: string,
  ledger: number
): Promise<void> {
  if (!db) {
    memoryCheckpoints.set(network, ledger);
    return;
  }

  await db.query(
    `
    INSERT INTO indexer_state (
      network,
      last_processed_ledger,
      updated_at
    )
    VALUES ($1, $2, NOW())
    ON CONFLICT (network)
    DO UPDATE SET
      last_processed_ledger = EXCLUDED.last_processed_ledger,
      updated_at = NOW()
    `,
    [network, ledger]
  );
}

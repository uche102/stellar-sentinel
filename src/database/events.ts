import { db } from "./db.js";

export interface SentinelEvent {
  id: string;
  contractId: string;
  txHash: string;
  ledger: number;
  eventName: string;
  type: string;
  topics: unknown[];
  value: unknown;
}

function stringify(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    typeof v === "bigint" ? v.toString() : v
  );
}

export async function saveEvent(event: SentinelEvent) {
  if (!db) {
    // In-memory mode: stdout is the sink (e.g. Render logs).
    console.log(`[event] ${stringify(event)}`);
    return;
  }

  await db.query(
    `
    INSERT INTO events (
      id,
      contract_id,
      transaction_hash,
      ledger,
      event_name,
      event_type,
      topics,
      value
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (id) DO NOTHING
    `,
    [
      event.id,
      event.contractId,
      event.txHash,
      event.ledger,
      event.eventName,
      event.type,
      stringify(event.topics),
      stringify(event.value),
    ]
  );
}

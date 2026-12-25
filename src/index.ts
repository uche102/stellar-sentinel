import "dotenv/config";
import { createServer } from "node:http";

import { getLatestLedger } from "./stellar/latest-ledger.js";
import { getEventsBetween } from "./stellar/events.js";
import { normalizeEvent } from "./stellar/normalizer.js";
import { saveEvent } from "./database/events.js";
import {
  getLastProcessedLedger,
  updateLastProcessedLedger,
} from "./database/indexer-state.js";
import { testDatabaseConnection, hasDatabase } from "./database/db.js";

const NETWORK = process.env.STELLAR_NETWORK ?? "stellar-testnet";
const INTERVAL_MS = Number(process.env.INDEXER_INTERVAL_MS ?? 15_000);
const RUN_ONCE = process.env.INDEXER_ONCE === "true";
// Render injects $PORT (web services). Background workers ignore it, but
// binding anyway keeps the same image usable as either service type.
const PORT = Number(process.env.PORT ?? 10000);

let checkpoint: number | null = null;
let lastRunAt: string | null = null;
let lastError: string | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One indexing pass: from the stored checkpoint up to the latest ledger. */
async function processOnce(): Promise<void> {
  const latestLedger = await getLatestLedger();
  console.log(`Latest ledger: ${latestLedger}`);

  const storedCheckpoint = await getLastProcessedLedger(NETWORK);

  let startLedger: number;

  if (storedCheckpoint === null) {
    startLedger = Math.max(1, latestLedger - 100);
    console.log(`No checkpoint found. Starting from ledger ${startLedger}`);
  } else {
    startLedger = storedCheckpoint + 1;
    console.log(`Checkpoint found: ${storedCheckpoint}`);
  }

  checkpoint = storedCheckpoint;

  if (startLedger > latestLedger) {
    console.log("No new ledgers to process.");
    return;
  }

  console.log(`Processing ledgers ${startLedger} → ${latestLedger}`);

  const result = await getEventsBetween(startLedger, latestLedger);
  console.log(`Events found: ${result.events.length}`);

  let saved = 0;
  for (const event of result.events) {
    const normalized = normalizeEvent(event);
    await saveEvent(normalized);
    saved++;
  }

  // Only update checkpoint after successful processing
  await updateLastProcessedLedger(NETWORK, latestLedger);
  checkpoint = latestLedger;

  console.log(`Events processed: ${saved}`);
  console.log(`Checkpoint updated to ledger ${latestLedger}`);
}

/** Minimal HTTP server so the process satisfies $PORT binding + health checks. */
function startHealthServer(): void {
  const server = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: lastError ? "degraded" : "ok",
          network: NETWORK,
          persistence: hasDatabase ? "postgres" : "memory",
          checkpoint,
          lastRunAt,
          lastError,
        })
      );
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  server.listen(PORT, () => {
    console.log(`Health server listening on port ${PORT} (GET /health)`);
  });

  const shutdown = () => {
    console.log("Shutting down…");
    server.close(() => process.exit(0));
    // Don't hang forever on open connections
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

async function main() {
  console.log("Stellar Sentinel indexer");
  console.log("========================");
  console.log(`Network: ${NETWORK}`);
  console.log(
    hasDatabase
      ? "Database: PostgreSQL (DATABASE_URL set) — events + checkpoint"
      : "Database: NONE (in-memory mode — events → stdout/logs, checkpoint in RAM)"
  );
  console.log(
    RUN_ONCE
      ? "Mode: run once (INDEXER_ONCE=true)"
      : `Mode: polling every ${INTERVAL_MS}ms (set INDEXER_ONCE=true for a single pass)`
  );

  if (hasDatabase) {
    const database = await testDatabaseConnection();
    console.log("PostgreSQL connected");
    console.log(`Database time: ${database.current_time}`);
  }

  // Health server only matters for the long-running (loop) mode; in
  // run-once mode it would keep the process alive after finishing.
  if (!RUN_ONCE) {
    startHealthServer();
  }

  // Poll forever (Render worker style) unless INDEXER_ONCE=true.
  // Transient RPC/DB errors are logged, not fatal — the next pass retries
  // from the last checkpoint, and events are inserted ON CONFLICT DO NOTHING.
  do {
    try {
      await processOnce();
      lastError = null;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      console.error("Indexing pass failed (will retry):", error);
    }
    lastRunAt = new Date().toISOString();

    if (!RUN_ONCE) {
      await sleep(INTERVAL_MS);
    }
  } while (!RUN_ONCE);
}

main().catch((error) => {
  console.error("Failed to start Stellar Sentinel:");
  console.error(error);
  process.exit(1);
});

import { NETWORKS, getRpc, type NetworkId } from "./config";
import { classifyEvent, type DecodedEvent, type RawRpcEvent } from "./decode";

/* ------------------------------------------------------------------ */
/* Horizon                                                             */
/* ------------------------------------------------------------------ */

export interface HorizonLedger {
  id: string;
  sequence: number;
  successful_transaction_count: number;
  failed_transaction_count: number;
  operation_count: number;
  closed_at: string;
  total_coins: string;
  fee_pool: string;
  base_fee_in_stroops: number;
  base_reserve_in_stroops: string;
  protocol_version: number;
  hash: string;
}

export interface HorizonBalance {
  balance: string;
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  limit?: string;
  is_authorized?: boolean;
  last_modified_ledger?: number;
  sponsor?: string;
}

export interface HorizonSigner {
  weight: number;
  key: string;
  type: string;
}

export interface HorizonAccount {
  id: string;
  account_id: string;
  sequence: string;
  subentry_count: number;
  inflation_destination?: string | null;
  home_domain?: string;
  master_key_weight: number;
  thresholds: { low_threshold: number; med_threshold: number; high_threshold: number };
  flags: {
    auth_required: boolean;
    auth_revocable: boolean;
    auth_immutable: boolean;
    auth_clawback_enabled?: boolean;
  };
  signers: HorizonSigner[];
  balances: HorizonBalance[];
  data?: Record<string, string>;
  last_modified_ledger?: number;
  created_at?: string;
  updated_at?: string;
}

async function horizonFetch<T>(network: NetworkId, path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${NETWORKS[network].horizonUrl}${path}`, { signal });
  if (res.status === 404) {
    throw new Error("not_found");
  }
  if (!res.ok) {
    throw new Error(`Horizon request failed (${res.status}) for ${path}`);
  }
  return (await res.json()) as T;
}

export async function fetchRecentLedgers(
  network: NetworkId,
  limit = 20,
  signal?: AbortSignal
): Promise<HorizonLedger[]> {
  const data = await horizonFetch<{ _embedded: { records: HorizonLedger[] } }>(
    network,
    `/ledgers?limit=${limit}&order=desc`,
    signal
  );
  return data._embedded.records;
}

export async function fetchAccount(
  network: NetworkId,
  accountId: string,
  signal?: AbortSignal
): Promise<HorizonAccount> {
  return horizonFetch<HorizonAccount>(
    network,
    `/accounts/${encodeURIComponent(accountId)}`,
    signal
  );
}

/* ------------------------------------------------------------------ */
/* Soroban RPC                                                         */
/* ------------------------------------------------------------------ */

export async function fetchLatestLedger(network: NetworkId): Promise<number> {
  const res = await getRpc(network).getLatestLedger();
  return res.sequence;
}

export interface RpcHealth {
  status: string;
  latestLedger?: number;
  networkPassphrase?: string;
  protocolVersion?: string;
}

export async function fetchRpcHealth(network: NetworkId): Promise<RpcHealth> {
  const [health, net] = await Promise.all([
    getRpc(network).getHealth().catch(() => null),
    getRpc(network).getNetwork().catch(() => null),
  ]);
  return {
    status: health?.status ?? "unknown",
    latestLedger: health?.latestLedger,
    networkPassphrase: net?.passphrase,
    protocolVersion: net?.protocolVersion,
  };
}

export interface FetchEventsOptions {
  startLedger?: number;
  endLedger?: number;
  contractIds?: string[];
  limit?: number;
  cursor?: string;
}

/**
 * Fetch one page (following cursors up to maxPages) of contract events and
 * return them decoded. Events are oldest-first as returned by the RPC.
 */
export async function fetchContractEvents(
  network: NetworkId,
  opts: FetchEventsOptions,
  maxPages = 1
): Promise<{ events: DecodedEvent[]; cursor: string | null; latestLedger: number }> {
  const rpcServer = getRpc(network);
  const all: DecodedEvent[] = [];
  let cursor: string | undefined = opts.cursor;

  for (let page = 0; page < maxPages; page++) {
    const req: Record<string, unknown> = {
      filters: [{ type: "contract", ...(opts.contractIds?.length ? { contractIds: opts.contractIds } : {}) }],
      limit: opts.limit ?? 100,
    };
    if (cursor) req.cursor = cursor;
    else {
      if (opts.startLedger) req.startLedger = opts.startLedger;
      if (opts.endLedger) req.endLedger = opts.endLedger;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await (rpcServer.getEvents as any)(req);
    const raw = (result.events ?? []) as RawRpcEvent[];
    for (const e of raw) all.push(classifyEvent(e));
    cursor = result.cursor as string | undefined;
    if (!cursor || raw.length === 0) break;
  }

  let latestLedger = opts.endLedger ?? 0;
  if (all.length) latestLedger = Math.max(latestLedger, ...all.map((e) => e.ledger));

  return { events: all, cursor: cursor ?? null, latestLedger };
}

/* ------------------------------------------------------------------ */
/* Transaction lookup                                                  */
/* ------------------------------------------------------------------ */

export interface TxInfo {
  hash: string;
  status: string;
  success: boolean;
  feeCharged: string;
  ledger: number;
  createdAt?: string | undefined;
  sourceAccount: string;
  operationCount: number;
  operationTypes: string[];
  networkPassphrase: string;
}

export async function fetchTransaction(network: NetworkId, hash: string): Promise<TxInfo> {
  const rpcServer = getRpc(network);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tx: any = await rpcServer.getTransaction(hash);
  const operationTypes: string[] = [];
  let operationCount = 0;
  let sourceAccount = "";
  try {
    const { TransactionBuilder } = await import("@stellar/stellar-sdk");
    const parsed = TransactionBuilder.fromXDR(tx.envelopeXdr, NETWORKS[network].passphrase);
    sourceAccount = String((parsed as unknown as { source?: string }).source ?? "");
    operationCount = parsed.operations.length;
    for (const op of parsed.operations) operationTypes.push(op.type);
  } catch {
    /* envelope may be fee-bump / v0; fields below still useful */
  }
  return {
    hash: tx.hash ?? hash,
    status: String(tx.status ?? "unknown"),
    success: tx.status === "SUCCESS",
    feeCharged: String(tx.feeCharged ?? "0"),
    ledger: Number(tx.ledger ?? 0),
    createdAt: tx.createdAt,
    sourceAccount,
    operationCount,
    operationTypes,
    networkPassphrase: NETWORKS[network].passphrase,
  } as TxInfo;
}

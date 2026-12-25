import { scValToNative, xdr } from "@stellar/stellar-sdk";

/**
 * Convert an scValToNative() result into something JSON-renderable:
 * bigint -> string, Map -> plain object, Uint8Array -> hex, recursive.
 */
export function sanitize(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Map) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of value.entries()) {
      out[String(k)] = sanitize(v);
    }
    return out;
  }
  if (value instanceof Uint8Array) {
    return Array.from(value)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === "object" && value !== null) {
    // Address-like objects from scValToNative in newer SDKs
    const maybe = value as { toString?: () => string; _arm?: string };
    if (typeof maybe.toString === "function" && maybe._arm) return maybe.toString();
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitize(v);
    }
    return out;
  }
  return value;
}

/** Decode one ScVal (SDK object or base64 XDR string) to a plain JS value. */
export function decodeScVal(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    try {
      return sanitize(scValToNative(xdr.ScVal.fromXDR(value, "base64")));
    } catch {
      return value;
    }
  }
  if (typeof value === "object") {
    try {
      return sanitize(scValToNative(value as xdr.ScVal));
    } catch {
      return value;
    }
  }
  return value;
}

export function decodeTopics(topics: unknown[]): unknown[] {
  return topics.map(decodeScVal);
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  } catch {
    return String(value);
  }
}

export type EventKind =
  | "transfer"
  | "approve"
  | "mint"
  | "burn"
  | "clawback"
  | "swap"
  | "fee"
  | "unknown";

export interface DecodedEvent {
  id: string;
  ledger: number;
  ledgerClosedAt?: string | undefined;
  txHash: string;
  contractId: string;
  eventName: string;
  kind: EventKind;
  topics: unknown[];
  value: unknown;
  /** Human summary e.g. "500 XLM · GA… → CA…" */
  summary: string;
  /** Amount as string (already sanitized) when the event carries one */
  amount?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/** Loose shape of an RPC getEvents entry (SDK Api.EventResponse). */
export interface RawRpcEvent {
  id: string;
  ledger: number;
  ledgerClosedAt?: string;
  txHash: string;
  contractId?: unknown;
  topic: unknown[];
  value: unknown;
}

function asAddress(v: unknown): string | undefined {
  return typeof v === "string" && (v.startsWith("G") || v.startsWith("C")) ? v : undefined;
}

function amountString(v: unknown): string | undefined {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v) && (typeof v[0] === "string" || typeof v[0] === "number")) {
    return String(v[0]);
  }
  return undefined;
}

/**
 * Classify + summarise a decoded Soroban contract event.
 * Covers SEP-41 / Stellar Asset Contract conventions:
 *   transfer topics=[transfer, from, to] value=amount
 *   approve  topics=[approve, from, spender] value=[amount, expirationLedger]
 *   mint     topics=[mint, to] value=amount
 *   burn     topics=[burn, from] value=amount
 *   clawback topics=[clawback, from] value=amount
 */
export function classifyEvent(raw: RawRpcEvent): DecodedEvent {
  const topics = decodeTopics(raw.topic ?? []);
  const value = decodeScVal(raw.value);
  const eventName = typeof topics[0] === "string" ? topics[0] : "unknown";

  let kind: EventKind = "unknown";
  let from: string | undefined;
  let to: string | undefined;
  const amount = amountString(value);

  switch (eventName) {
    case "transfer":
      kind = "transfer";
      from = asAddress(topics[1]);
      to = asAddress(topics[2]);
      break;
    case "approve":
      kind = "approve";
      from = asAddress(topics[1]);
      to = asAddress(topics[2]);
      break;
    case "mint":
      kind = "mint";
      to = asAddress(topics[1]);
      break;
    case "burn":
      kind = "burn";
      from = asAddress(topics[1]);
      break;
    case "clawback":
      kind = "clawback";
      from = asAddress(topics[1]);
      break;
    case "swap":
      kind = "swap";
      break;
    case "fee":
      kind = "fee";
      from = asAddress(topics[1]);
      break;
    default:
      kind = "unknown";
  }

  let summary = eventName;
  if (kind === "transfer" && amount) {
    summary = `${amount} tokens${from && to ? ` · ${from.slice(0, 6)}… → ${to.slice(0, 6)}…` : ""}`;
  } else if (kind === "approve" && amount) {
    summary = `approve ${amount} tokens`;
  } else if ((kind === "mint" || kind === "burn" || kind === "clawback") && amount) {
    summary = `${kind} ${amount} tokens`;
  } else if (kind === "fee" && amount) {
    summary = `${amount} stroops fee`;
  } else if (amount) {
    summary = `${eventName} · ${amount}`;
  }

  return {
    id: raw.id,
    ledger: raw.ledger,
    ledgerClosedAt: raw.ledgerClosedAt,
    txHash: raw.txHash,
    contractId: typeof raw.contractId === "string" ? raw.contractId : String(raw.contractId ?? ""),
    eventName,
    kind,
    topics,
    value,
    summary,
    amount,
    from,
    to,
  };
}

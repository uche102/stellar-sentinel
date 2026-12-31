import { NETWORKS, type NetworkId } from "./config";

/**
 * Agent Payments data layer.
 *
 * Two honest, read-only sources:
 *  1. Horizon `/payments` — the classic payment operations stream. Small
 *     payments are flagged as *agent candidates* (a heuristic for
 *     machine-to-machine / API billing traffic, never presented as proof).
 *  2. x402 tooling — build a draft HTTP 402 payment requirement for a
 *     facilitator, and probe a live endpoint to see if it demands payment.
 *     Building/probing never moves funds.
 */

/* ---------------- Horizon payments feed ---------------- */

export interface HorizonPayment {
  id: string;
  type?: string;
  from?: string;
  source_account?: string;
  to?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  amount?: string;
  transaction_hash?: string;
  tx_hash?: string;
  created_at?: string;
}

export function assetLabel(p: HorizonPayment): string {
  if (!p.asset_type || p.asset_type === "native") return "XLM";
  return p.asset_code ?? "Other";
}

export function paymentFrom(p: HorizonPayment): string {
  return p.from ?? p.source_account ?? "";
}

export function paymentTx(p: HorizonPayment): string {
  return p.transaction_hash ?? p.tx_hash ?? "";
}

export function paymentAmount(p: HorizonPayment): number {
  const n = parseFloat(p.amount ?? "0");
  return Number.isFinite(n) ? n : 0;
}

export async function fetchRecentPayments(
  network: NetworkId,
  limit = 100,
  signal?: AbortSignal
): Promise<HorizonPayment[]> {
  const url = `${NETWORKS[network].horizonUrl}/payments?limit=${limit}&order=desc`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) throw new Error(`Horizon /payments failed: HTTP ${res.status}`);
  const json = (await res.json()) as { _embedded?: { records?: HorizonPayment[] } };
  const records = json?._embedded?.records;
  if (!Array.isArray(records)) throw new Error("Unexpected Horizon /payments response shape.");
  return records.filter((r) => paymentFrom(r) && r.to);
}

/* ---------------- x402 requirement builder ---------------- */

export type PayCurrency = "USDC" | "EURC" | "XLM";

/**
 * Stellar Asset Contract (SAC) addresses for the builder defaults.
 * USDC testnet SAC is the same contract used by the Explorer examples;
 * mainnet USDC/EURC SACs are the canonical Circle asset contracts.
 * EURC on testnet has no default here — the field stays editable.
 */
export const PAY_ASSET_CONTRACTS: Record<PayCurrency, Partial<Record<NetworkId, string>>> = {
  USDC: {
    testnet: "CAHSI7R7QBCAB4VBAGS6RHUJZCH27PASRIYKF3QY3SGHCI5B4QMWKWRY",
    mainnet: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
  },
  EURC: {
    mainnet: "CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV",
  },
  XLM: {
    mainnet: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
  },
};

/** Decimal string -> base units (7 decimals on Stellar). Null if invalid/zero. */
export function toBaseUnits(amount: string): string | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) return null;
  const whole = BigInt(m[1]!);
  const frac = BigInt((m[2] ?? "").padEnd(7, "0") || "0");
  const base = whole * 10_000_000n + frac;
  return base > 0n ? base.toString() : null;
}

export interface X402RequirementInput {
  network: NetworkId;
  resource: string;
  description: string;
  payTo: string;
  currency: PayCurrency;
  /** SAC contract (C…); empty means "native" for XLM. */
  assetContract: string;
  /** Price in human units, e.g. "0.01". */
  amount: string;
}

export function buildX402Requirement(input: X402RequirementInput): {
  x402Version: number;
  accepts: Record<string, unknown>[];
} {
  const base = toBaseUnits(input.amount) ?? "0";
  return {
    x402Version: 1,
    accepts: [
      {
        scheme: "exact",
        network: input.network === "mainnet" ? "stellar:pubnet" : "stellar:testnet",
        maxAmountRequired: base,
        resource: input.resource.trim(),
        description: input.description.trim() || "Paid resource",
        mimeType: "application/json",
        payTo: input.payTo.trim(),
        maxTimeoutSeconds: 60,
        asset: input.assetContract.trim() || "native",
        extra: { assetCode: input.currency },
      },
    ],
  };
}

/* ---------------- x402 endpoint probe ---------------- */

export interface ProbeAccept {
  scheme?: string;
  network?: string;
  asset?: string;
  maxAmountRequired?: string;
  payTo?: string;
  [key: string]: unknown;
}

export interface ProbeResult {
  status: number;
  /** payment-required for HTTP 402; ok for 2xx; other otherwise. */
  kind: "payment-required" | "ok" | "other";
  accepts: ProbeAccept[] | null;
  body: string;
  error?: string;
}

/**
 * GETs a URL *without paying* and reports whether it gates on x402.
 * Browsers may block cross-origin reads (missing CORS headers) — that
 * failure is reported honestly instead of being treated as a verdict.
 */
export async function probeX402(rawUrl: string): Promise<ProbeResult> {
  const url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    return { status: 0, kind: "other", accepts: null, body: "", error: "Enter a full http(s) URL." };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: ctrl.signal });
    const text = await res.text();
    let accepts: ProbeAccept[] | null = null;
    try {
      const json = JSON.parse(text) as { accepts?: unknown };
      if (Array.isArray(json?.accepts)) accepts = json.accepts as ProbeAccept[];
    } catch {
      /* non-JSON body */
    }
    return {
      status: res.status,
      kind: res.status === 402 ? "payment-required" : res.status >= 200 && res.status < 300 ? "ok" : "other",
      accepts,
      body: text.slice(0, 4000),
    };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return {
      status: 0,
      kind: "other",
      accepts: null,
      body: "",
      error: aborted
        ? "Request timed out after 10s."
        : "Could not read the endpoint from the browser (network error or missing CORS headers). A server-side curl may still reach it.",
    };
  } finally {
    clearTimeout(timer);
  }
}

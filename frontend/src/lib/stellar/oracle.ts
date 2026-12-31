/**
 * Price Guard: XLM/USD as the median of independent public oracles.
 * Flags DIVERGED when any source deviates >2% from the median and STALE
 * when the newest quote is older than 2 minutes — the guard pattern
 * lending apps use before trusting a price. Keyless public APIs only;
 * failed sources are reported, never invented.
 */

export interface OracleQuote {
  source: string;
  price: number | null;
  fetchedAt: number;
  ok: boolean;
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function quote(source: string, fn: () => Promise<number>): Promise<OracleQuote> {
  const fetchedAt = Date.now();
  try {
    const price = await fn();
    if (!Number.isFinite(price) || price <= 0) throw new Error("bad price");
    return { source, price, fetchedAt: Date.now(), ok: true };
  } catch {
    return { source, price: null, fetchedAt, ok: false };
  }
}

export async function fetchOracleQuotes(): Promise<OracleQuote[]> {
  return Promise.all([
    quote("CoinGecko", async () => {
      const d = await fetchJson(
        "https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd"
      );
      return Number(d?.stellar?.usd);
    }),
    quote("Binance", async () => {
      const d = await fetchJson("https://api.binance.com/api/v3/ticker/price?symbol=XLMUSDT");
      return Number(d?.price);
    }),
    quote("Kraken", async () => {
      const d = await fetchJson("https://api.kraken.com/0/public/Ticker?pair=XLMUSD");
      return Number(d?.result?.XLMUSD?.c?.[0]);
    }),
    quote("Coinbase", async () => {
      // Kraken's REST API has no reliable CORS allowance for browsers, so
      // it often fails in-page; Coinbase Exchange serves CORS * and has
      // carried the guard's third vote since. Failures stay visible.
      const d = await fetchJson("https://api.exchange.coinbase.com/products/XLM-USD/ticker");
      return Number(d?.price);
    }),
  ]);
}

export type GuardStatus = "ok" | "diverged" | "stale" | "unavailable";

export interface PriceGuard {
  median: number | null;
  quotes: OracleQuote[];
  maxDeviationPct: number | null;
  status: GuardStatus;
  newestAt: number | null;
}

export const MAX_DEVIATION_PCT = 2;
export const STALE_MS = 120_000;

export function evaluateGuard(quotes: OracleQuote[], nowMs: number): PriceGuard {
  const valid = quotes.filter((q) => q.ok && q.price !== null);
  const newestAt = valid.length ? Math.max(...valid.map((q) => q.fetchedAt)) : null;
  if (valid.length < 2 || newestAt === null) {
    return { median: null, quotes, maxDeviationPct: null, status: "unavailable", newestAt };
  }
  const sorted = valid.map((q) => q.price as number).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? sorted[sorted.length - 1] ?? 0;
  const lower = sorted[mid - 1] ?? upper;
  const median = sorted.length % 2 ? upper : (lower + upper) / 2;
  const maxDeviationPct = Math.max(
    ...valid.map((q) => Math.abs(((q.price as number) - median) / median) * 100)
  );
  const status: GuardStatus =
    nowMs - newestAt > STALE_MS ? "stale" : maxDeviationPct > MAX_DEVIATION_PCT ? "diverged" : "ok";
  return { median, quotes, maxDeviationPct, status, newestAt };
}

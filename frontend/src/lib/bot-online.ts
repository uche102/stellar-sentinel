import { evaluateGuard, fetchOracleQuotes } from "./stellar/oracle";

/**
 * Online answering for the Sentinel Bot (used when the built-in knowledge
 * base has no confident match, or the question asks about live data):
 *  1. Live Price Guard oracles for price/Kraken-status questions.
 *  2. The repo README from GitHub for Sentinel-specific questions
 *     (extractive snippet, live from the branch).
 *  3. Wikipedia summary + DuckDuckGo Instant Answer for general topics.
 * Every online answer carries its source. All fetches are keyless and
 * timeout-bounded; failures return null so the bot can fall back honestly.
 */

const STOP = new Set([
  "the", "and", "for", "what", "why", "how", "does", "did", "can", "you", "your", "yours",
  "about", "this", "that", "with", "from", "into", "are", "was", "were", "isn", "tell", "me",
  "please", "sentinel", "stellar", "app", "site",
]);

function tokens(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

function clean(v?: string | null): string {
  return (v ?? "").replace(/\s+/g, " ").trim();
}

function trunc(v: string, n: number): string {
  return v.length > n ? v.slice(0, n - 1) + "…" : v;
}

async function fetchText(url: string, timeoutMs = 7000, headers?: Record<string, string>): Promise<string> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

async function fetchJson(url: string, timeoutMs = 7000): Promise<any> {
  return JSON.parse(await fetchText(url, timeoutMs));
}

/* ---------------- live Price Guard answer ---------------- */

async function tryLivePriceAnswer(q: string): Promise<string | null> {
  if (!/(price|kraken|coinbase|binance|coingecko|oracle)/.test(q)) return null;
  if (!/(now|current|currently|live|today|down|failing|failed|status|reachable)/.test(q)) return null;
  try {
    const quotes = await fetchOracleQuotes();
    const guard = evaluateGuard(quotes, Date.now());
    const rows = quotes
      .map((x) => `${x.source}: ${x.ok && x.price !== null ? "$" + x.price.toFixed(6) : "failed (not reachable from this browser)"}`)
      .join(" · ");
    const median = guard.median !== null ? "$" + guard.median.toFixed(6) : "unavailable";
    return `Live Price Guard check, just now: ${rows}. Median ${median}, status ${guard.status.toUpperCase()} — DIVERGED means a source is >2% off the median, STALE means the newest quote is over 2 minutes old. Sentinel needs at least 2 live sources; Kraken often fails in browsers (no reliable CORS), which is why Coinbase was added.`;
  } catch {
    return null;
  }
}

/* ---------------- GitHub README (live Sentinel facts) ---------------- */

let readmeCache: Promise<string> | null = null;

function loadReadme(): Promise<string> {
  if (!readmeCache) {
    readmeCache = (async () => {
      try {
        return await fetchText(
          "https://api.github.com/repos/uche102/stellar-sentinel/readme?ref=arena/f1ba2250-stellar-sentinel",
          8000,
          { Accept: "application/vnd.github.raw+json" }
        );
      } catch {
        return await fetchText(
          "https://raw.githubusercontent.com/uche102/stellar-sentinel/arena/f1ba2250-stellar-sentinel/README.md",
          8000
        );
      }
    })().catch((e) => {
      readmeCache = null;
      throw e;
    });
  }
  return readmeCache;
}

function extractFromReadme(md: string, q: string): string | null {
  const toks = tokens(q);
  if (!toks.length) return null;
  const blocks = md
    .split(/\n{2,}/)
    .map((b) =>
      clean(
        b
          .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/[#>*`_|\[\]]/g, " ")
          .replace(/\s+/g, " ")
      )
    )
    .filter((b) => b.length >= 40);
  let best: string | null = null;
  let bestScore = 0;
  for (const b of blocks) {
    const low = b.toLowerCase();
    const score = toks.filter((t) => low.includes(t)).length;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  if (!best || bestScore < 1) return null;
  return trunc(best, 600);
}

/* ---------------- Wikipedia + DuckDuckGo ---------------- */

async function wikiAnswer(q: string): Promise<string | null> {
  const data = await fetchJson(
    `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=5&namespace=0&format=json&origin=*`
  );
  const title: string | undefined = data?.[1]?.[0];
  if (!title) return null;
  const sum = await fetchJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
  );
  const extract = clean(sum?.extract);
  const url: string | undefined = sum?.content_urls?.desktop?.page;
  if (!extract) return null;
  return `From Wikipedia ("${title}"): ${trunc(extract, 650)}${url ? `\nSource: ${url}` : ""}`;
}

async function duckAnswer(q: string): Promise<string | null> {
  const d = await fetchJson(
    `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
  );
  const text =
    clean(d?.AbstractText) ||
    clean(d?.Answer) ||
    clean(d?.RelatedTopics?.find((t: any) => t?.Text)?.Text);
  if (!text) return null;
  const url: string | undefined = d?.AbstractURL;
  return `From DuckDuckGo: ${trunc(text, 650)}${url ? `\nSource: ${url}` : ""}`;
}

/* ---------------- combined online answer ---------------- */

export async function answerFromOnline(raw: string): Promise<string | null> {
  const q = raw.trim();
  if (!q) return null;

  const live = await tryLivePriceAnswer(q.toLowerCase()).catch(() => null);
  if (live) return live;

  const isSentinelSpecific = /sentinel|github|readme|this app|this site|the app|the site/.test(
    q.toLowerCase()
  );

  if (isSentinelSpecific) {
    try {
      const hit = extractFromReadme(await loadReadme(), q);
      if (hit) return `${hit}\nSource: live GitHub README (uche102/stellar-sentinel)`;
    } catch {
      /* fall through to web */
    }
  }

  try {
    const w = await wikiAnswer(q);
    if (w) return w;
  } catch {
    /* try next source */
  }

  try {
    const d = await duckAnswer(q);
    if (d) return d;
  } catch {
    /* try README as last resort */
  }

  try {
    const hit = extractFromReadme(await loadReadme(), q);
    if (hit) return `${hit}\nSource: live GitHub README (uche102/stellar-sentinel)`;
  } catch {
    /* nothing online answered */
  }

  return null;
}

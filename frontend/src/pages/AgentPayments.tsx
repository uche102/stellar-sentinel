import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowRight,
  Coins,
  Eye,
  Gauge,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import { shortId, type NetworkId } from "../lib/stellar/config";
import {
  PAY_ASSET_CONTRACTS,
  assetLabel,
  buildX402Requirement,
  fetchRecentPayments,
  paymentAmount,
  paymentFrom,
  paymentTx,
  probeX402,
  toBaseUnits,
  type HorizonPayment,
  type PayCurrency,
  type ProbeResult,
} from "../lib/stellar/agentpay";
import { Addr, Badge, Card, EmptyState, ErrorBox, Spinner, Stat, fmtNum, timeAgo } from "../components/ui";

const REFRESH_MS = 20_000;
const WATCH_KEY = "sentinel.agentWatch.v1";
const ASSET_FILTERS = ["all", "XLM", "USDC", "EURC", "Other"] as const;
type AssetFilter = (typeof ASSET_FILTERS)[number];

const G_RE = /^G[A-Z2-7]{55}$/;
const C_RE = /^C[A-Z2-7]{55}$/;

function loadWatchlist(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && G_RE.test(x)) : [];
  } catch {
    return [];
  }
}

/**
 * Agent Payments dashboard.
 *
 * Indexes the live Horizon payment stream and flags small payments as
 * agent candidates (heuristic for x402/MPP-style machine billing), lets you
 * watch agent accounts locally, plan an agent budget, build a draft x402
 * HTTP 402 payment requirement, and probe a live endpoint without paying.
 * Read-only: nothing here signs, charges, or moves funds.
 */
export default function AgentPayments({ network }: { network: NetworkId }) {
  const [payments, setPayments] = useState<HorizonPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [thresholdStr, setThresholdStr] = useState("10");
  const [assetFilter, setAssetFilter] = useState<AssetFilter>("all");
  const [candidatesOnly, setCandidatesOnly] = useState(false);

  const [watchlist, setWatchlist] = useState<string[]>(loadWatchlist);
  const [watchInput, setWatchInput] = useState("");
  const [watchError, setWatchError] = useState<string | null>(null);

  const [priceStr, setPriceStr] = useState("0.01");
  const [callsStr, setCallsStr] = useState("100");
  const [capStr, setCapStr] = useState("25");

  const [resource, setResource] = useState("https://example.com/api/premium-data");
  const [amount, setAmount] = useState("0.01");
  const [currency, setCurrency] = useState<PayCurrency>("USDC");
  const [assetContract, setAssetContract] = useState(PAY_ASSET_CONTRACTS.USDC.testnet ?? "");
  const [payTo, setPayTo] = useState("GCJK26HEMS2SMUVIZBWUFM7R3WAYYK2N3NB6P3NTNO4DML36P4D5C5LB");
  const [description, setDescription] = useState("Premium market data");

  const [probeUrl, setProbeUrl] = useState("");
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const rows = await fetchRecentPayments(network, 100, signal);
        if (signal?.aborted) return;
        setPayments(rows);
        setError(null);
        setUpdatedAt(Date.now());
      } catch (e) {
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [network]
  );

  useEffect(() => {
    setLoading(true);
    const ctrl = new AbortController();
    void load(ctrl.signal);
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => {
      ctrl.abort();
      clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(watchlist));
    } catch {
      /* storage unavailable */
    }
  }, [watchlist]);

  // Keep the builder's asset contract in step with currency + network.
  useEffect(() => {
    setAssetContract(PAY_ASSET_CONTRACTS[currency][network] ?? "");
  }, [currency, network]);

  const threshold = useMemo(() => {
    const n = parseFloat(thresholdStr);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [thresholdStr]);

  const isCandidate = useCallback(
    (p: HorizonPayment) => {
      const a = paymentAmount(p);
      return threshold !== null && a > 0 && a <= threshold;
    },
    [threshold]
  );

  const stats = useMemo(() => {
    const candidates = payments.filter(isCandidate).length;
    const senders = new Set(payments.map(paymentFrom)).size;
    const watched = payments.filter(
      (p) => watchlist.includes(paymentFrom(p)) || watchlist.includes(p.to ?? "")
    ).length;
    return { candidates, senders, watched };
  }, [payments, isCandidate, watchlist]);

  const filtered = useMemo(
    () =>
      payments.filter((p) => {
        if (candidatesOnly && !isCandidate(p)) return false;
        if (assetFilter === "all") return true;
        const label = assetLabel(p);
        const bucket = ["XLM", "USDC", "EURC"].includes(label) ? label : "Other";
        return bucket === assetFilter;
      }),
    [payments, candidatesOnly, isCandidate, assetFilter]
  );

  function addWatch(e: FormEvent) {
    e.preventDefault();
    const v = watchInput.trim();
    if (!G_RE.test(v)) {
      setWatchError("Enter a valid Stellar account (G…, 56 characters).");
      return;
    }
    setWatchError(null);
    setWatchlist((w) => (w.includes(v) ? w : [...w, v]));
    setWatchInput("");
  }

  /* budget planner */
  const budget = useMemo(() => {
    const price = parseFloat(priceStr);
    const calls = parseFloat(callsStr);
    const cap = parseFloat(capStr);
    const ok =
      Number.isFinite(price) && price > 0 &&
      Number.isFinite(calls) && calls > 0 &&
      Number.isFinite(cap) && cap > 0;
    if (!ok) return null;
    const daily = price * calls;
    const monthly = daily * 30;
    return { daily, monthly, affordable: Math.floor(cap / price), within: monthly <= cap };
  }, [priceStr, callsStr, capStr]);

  /* x402 builder */
  const builderErrors = useMemo(() => {
    const errs: string[] = [];
    if (!/^https?:\/\//i.test(resource.trim())) errs.push("Resource must be a full http(s) URL.");
    if (!toBaseUnits(amount)) errs.push("Price must be a positive amount with at most 7 decimal places.");
    if (!G_RE.test(payTo.trim())) errs.push("Pay-to must be a valid Stellar account (G…).");
    if (currency !== "XLM" && !C_RE.test(assetContract.trim()))
      errs.push(`Enter the ${currency} Stellar Asset Contract (C…) for this network.`);
    if (currency === "XLM" && assetContract.trim() && !C_RE.test(assetContract.trim()))
      errs.push("XLM asset contract must be a C… address, or left blank for native.");
    return errs;
  }, [resource, amount, payTo, currency, assetContract]);

  const payloadJson = useMemo(() => {
    if (builderErrors.length) return "";
    return JSON.stringify(
      buildX402Requirement({ network, resource, description, payTo, currency, assetContract, amount }),
      null,
      2
    );
  }, [builderErrors, network, resource, description, payTo, currency, assetContract, amount]);

  async function runProbe(e: FormEvent) {
    e.preventDefault();
    setProbing(true);
    setProbe(null);
    try {
      setProbe(await probeX402(probeUrl));
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Agent Payments</h1>
          <p className="page-sub">
            Machine-to-machine billing on Stellar {network === "testnet" ? "testnet" : "mainnet"}: a live feed of
            small payments (potential x402 / MPP agent traffic), account watches, a budget planner and a draft
            x402 requirement builder. Read-only — Sentinel never charges anyone.
          </p>
        </div>
        <div className="head-actions">
          <span className="live-chip"><span className="live-dot" /> LIVE FEED</span>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <Stat label="Payments scanned" value={fmtNum(payments.length)} sub="last 100 classic payments" mono />
        <Stat
          label="Agent candidates"
          value={fmtNum(stats.candidates)}
          sub={threshold !== null ? `≤ ${threshold} per payment` : "set a threshold below"}
          mono
        />
        <Stat label="Unique senders" value={fmtNum(stats.senders)} sub="in the scanned window" mono />
        <Stat label="Watch hits" value={fmtNum(stats.watched)} sub={`${watchlist.length} watched account${watchlist.length === 1 ? "" : "s"}`} mono />
      </div>

      <Card>
        <div className="card-head">
          <h2><Activity size={17} /> Live payment feed</h2>
          <div className="ap-actions">
            <button
              type="button"
              className={`chip ${candidatesOnly ? "chip-active" : ""}`}
              onClick={() => setCandidatesOnly((v) => !v)}
            >
              <Zap size={13} /> Candidates only
            </button>
            <Badge tone="accent">READ-ONLY</Badge>
          </div>
        </div>

        <div className="watch-controls">
          <div className="watch-row">
            <input
              className="filter-input threshold-input mono"
              style={{ maxWidth: 220 }}
              inputMode="decimal"
              value={thresholdStr}
              onChange={(e) => setThresholdStr(e.target.value)}
              placeholder="Candidate ≤ amount"
              aria-label="Candidate threshold (amount per payment)"
            />
            <div className="chip-row" role="group" aria-label="Asset filter">
              {ASSET_FILTERS.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`chip ${assetFilter === a ? "chip-active" : ""}`}
                  onClick={() => setAssetFilter(a)}
                >
                  {a === "all" ? "All assets" : a}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error ? <ErrorBox message={error} /> : null}

        {loading && !payments.length ? (
          <Spinner label="Scanning recent payments from Horizon…" />
        ) : filtered.length === 0 ? (
          <EmptyState title="No payments match">
            Nothing in the last 100 payments matches this filter. Try a higher threshold or a different asset.
          </EmptyState>
        ) : (
          <ul className="event-list">
            {filtered.slice(0, 50).map((p) => {
              const label = assetLabel(p);
              const candidate = isCandidate(p);
              const from = paymentFrom(p);
              const watchedRow = watchlist.includes(from) || watchlist.includes(p.to ?? "");
              const tx = paymentTx(p);
              return (
                <li key={p.id} className={`event-row ${watchedRow ? "ap-row-watched" : ""}`}>
                  <div className="event-main">
                    <Badge tone={candidate ? "ok" : "neutral"}>
                      {candidate ? "AGENT CANDIDATE" : label}
                    </Badge>
                    <span className="ap-amount mono">
                      {p.amount ?? "0"} {label}
                    </span>
                    {watchedRow ? <Badge tone="accent">WATCHED</Badge> : null}
                  </div>
                  <div className="event-meta ap-flow">
                    <Addr value={from} network={network} kind="account" />
                    <ArrowRight size={13} className="muted" />
                    {p.to ? <Addr value={p.to} network={network} kind="account" /> : null}
                    {p.created_at ? <span className="muted">{timeAgo(p.created_at)}</span> : null}
                    {tx ? <Addr value={tx} network={network} kind="tx" /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="hint">
          “Agent candidate” = a payment at or under your threshold — the size pattern of x402/MPP machine billing.
          It is a heuristic, not proof an AI agent sent it.
          {updatedAt ? ` Updated ${new Date(updatedAt).toLocaleTimeString()}.` : ""}
        </p>
      </Card>

      <div className="two-col">
        <Card>
          <div className="card-head">
            <h2><Eye size={17} /> Watch an agent account</h2>
            <Badge tone="neutral">THIS BROWSER ONLY</Badge>
          </div>
          <form className="watch-controls" onSubmit={addWatch}>
            <div className="watch-row">
              <input
                className="filter-input mono"
                value={watchInput}
                onChange={(e) => setWatchInput(e.target.value)}
                placeholder="Agent account G…"
                aria-label="Agent account to watch"
                spellCheck={false}
              />
              <button type="submit" className="btn btn-primary"><Plus size={14} /> Watch</button>
            </div>
            {watchError ? <div className="error-text" role="alert">{watchError}</div> : null}
          </form>
          {watchlist.length ? (
            <div className="chip-row">
              {watchlist.map((w) => (
                <span key={w} className="chip chip-static mono-sm">
                  {shortId(w)}
                  <button
                    type="button"
                    className="copy-btn"
                    aria-label={`Stop watching ${shortId(w)}`}
                    onClick={() => setWatchlist((list) => list.filter((x) => x !== w))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="hint" style={{ marginTop: 0 }}>
              No watched accounts yet. Add an agent/service wallet and its payments highlight in the feed.
            </p>
          )}
          <p className="hint">Watchlist is stored in localStorage only — no account or server involved.</p>
        </Card>

        <Card>
          <div className="card-head">
            <h2><Gauge size={17} /> Agent budget planner</h2>
            <Badge tone="accent">PLANNER</Badge>
          </div>
          <div className="form">
            <label>
              <span>Price per call (e.g. USDC)</span>
              <input inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} />
            </label>
            <label>
              <span>Calls per day</span>
              <input inputMode="numeric" value={callsStr} onChange={(e) => setCallsStr(e.target.value)} />
            </label>
            <label>
              <span>30-day budget cap</span>
              <input inputMode="decimal" value={capStr} onChange={(e) => setCapStr(e.target.value)} />
            </label>
          </div>
          {budget ? (
            <>
              <dl className="kv" style={{ marginTop: 12 }}>
                <div><dt>Estimated daily spend</dt><dd className="mono">{budget.daily.toFixed(2)}</dd></div>
                <div><dt>Estimated 30-day spend</dt><dd className="mono">{budget.monthly.toFixed(2)}</dd></div>
                <div><dt>Calls affordable under cap</dt><dd className="mono">{fmtNum(budget.affordable)}</dd></div>
              </dl>
              <p className="hint ap-actions">
                <Badge tone={budget.within ? "ok" : "warn"}>{budget.within ? "WITHIN BUDGET" : "OVER BUDGET"}</Badge>
                <span>Same unit as price per call. Raise the cap or lower calls/day to fit.</span>
              </p>
            </>
          ) : (
            <p className="hint">Enter a positive price, call volume and cap to see the projection.</p>
          )}
        </Card>
      </div>

      <div className="two-col">
        <Card>
          <div className="card-head">
            <h2><Coins size={17} /> x402 requirement builder</h2>
            <Badge tone="accent">BUILDER · DRAFT</Badge>
          </div>
          <div className="form">
            <label>
              <span>Paid resource URL</span>
              <input value={resource} onChange={(e) => setResource(e.target.value)} spellCheck={false} />
            </label>
            <div className="watch-row">
              <label style={{ flex: "1 1 160px" }}>
                <span className="field-label">Price</span>
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label style={{ flex: "1 1 160px" }}>
                <span className="field-label">Currency</span>
                <select
                  className="cc-select"
                  style={{ flex: "1 1 auto", width: "100%" }}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as PayCurrency)}
                  aria-label="Currency"
                >
                  <option value="USDC">USDC</option>
                  <option value="EURC">EURC</option>
                  <option value="XLM">XLM</option>
                </select>
              </label>
            </div>
            <label>
              <span>Asset contract (Stellar Asset Contract, C…)</span>
              <input
                className="mono"
                value={assetContract}
                onChange={(e) => setAssetContract(e.target.value.trim())}
                placeholder={currency === "XLM" ? "Leave blank for native XLM" : "C… contract for this network"}
                spellCheck={false}
              />
            </label>
            <label>
              <span>Pay-to account (G…)</span>
              <input className="mono" value={payTo} onChange={(e) => setPayTo(e.target.value.trim())} spellCheck={false} />
            </label>
            <label>
              <span>Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
          </div>
          {builderErrors.map((err) => (
            <p key={err} className="error-text" role="alert">{err}</p>
          ))}
          {payloadJson ? (
            <>
              <pre className="code-block ap-json" style={{ marginTop: 12 }}>{payloadJson}</pre>
              <p className="hint">
                Draft HTTP 402 body (x402 “exact” scheme on {network}) for your server/facilitator to return.
                Review the asset contract before going live — building this moves no funds.
              </p>
            </>
          ) : null}
        </Card>

        <Card>
          <div className="card-head">
            <h2><Link2 size={17} /> Probe an x402 endpoint</h2>
            <Badge tone="neutral">NO PAYMENT SENT</Badge>
          </div>
          <form className="watch-controls" onSubmit={runProbe}>
            <div className="watch-row">
              <input
                className="filter-input mono"
                value={probeUrl}
                onChange={(e) => setProbeUrl(e.target.value)}
                placeholder="https://api.example.com/paid-data"
                aria-label="Endpoint URL to probe"
                spellCheck={false}
              />
              <button type="submit" className="btn btn-primary" disabled={probing}>
                <ShieldCheck size={14} /> {probing ? "Probing…" : "Probe"}
              </button>
            </div>
          </form>

          {probing ? <Spinner label="Requesting the endpoint without paying…" /> : null}

          {!probing && probe?.error ? (
            <>
              <ErrorBox message={probe.error} />
              <p className="hint">
                Tip: many APIs block browser reads without CORS headers. From a terminal,
                <span className="inline-code">curl -i &lt;url&gt;</span> shows the raw 402 response.
              </p>
            </>
          ) : null}

          {!probing && probe && !probe.error ? (
            <>
              <dl className="kv">
                <div><dt>HTTP status</dt><dd className="mono">{probe.status}</dd></div>
                <div>
                  <dt>Verdict</dt>
                  <dd>
                    <Badge tone={probe.kind === "payment-required" ? "ok" : probe.kind === "ok" ? "neutral" : "warn"}>
                      {probe.kind === "payment-required"
                        ? "402 · PAYMENT REQUIRED (x402)"
                        : probe.kind === "ok"
                          ? "OPEN · NO PAYMENT GATE SEEN"
                          : "OTHER RESPONSE"}
                    </Badge>
                  </dd>
                </div>
              </dl>
              {probe.accepts && probe.accepts.length ? (
                <>
                  <p className="hint">Accepted payment schemes returned by the server:</p>
                  {probe.accepts.map((a, i) => (
                    <dl className="kv" key={i} style={{ marginTop: 8 }}>
                      <div><dt>Scheme</dt><dd className="mono">{a.scheme ?? "—"}</dd></div>
                      <div><dt>Network</dt><dd className="mono">{a.network ?? "—"}</dd></div>
                      <div><dt>Asset</dt><dd className="mono">{a.asset ? shortId(a.asset, 10, 8) : "—"}</dd></div>
                      <div><dt>Amount required (base units)</dt><dd className="mono">{a.maxAmountRequired ?? "—"}</dd></div>
                      <div><dt>Pay to</dt><dd className="mono">{a.payTo ? shortId(a.payTo, 10, 8) : "—"}</dd></div>
                    </dl>
                  ))}
                </>
              ) : null}
              {probe.body ? (
                <details className="event-raw" style={{ marginTop: 10 }}>
                  <summary>Raw response body</summary>
                  <pre className="code-block" style={{ marginTop: 8 }}>{probe.body}</pre>
                </details>
              ) : null}
            </>
          ) : null}

          {!probing && !probe ? (
            <p className="hint" style={{ marginTop: 0 }}>
              Paste a paid API URL and Sentinel will request it <strong>without paying</strong> and show whether it
              answers 402 with an x402 payment requirement — plus the schemes, asset and price it asks for.
            </p>
          ) : null}
        </Card>
      </div>

      <div className="notice" role="note">
        <ShieldCheck size={17} />
        <span>
          Everything on this page is read-only or a local draft: the feed indexes public Horizon data, the budget
          planner is arithmetic, the builder only formats JSON, and the probe never pays. Agent spend still belongs
          in your wallet, with limits you control.
        </span>
      </div>
    </div>
  );
}

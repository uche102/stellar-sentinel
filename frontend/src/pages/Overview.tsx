import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Clock3, Cpu, Layers, RefreshCw, ShieldCheck } from "lucide-react";
import { fetchRecentLedgers, fetchRpcHealth, type HorizonLedger } from "../lib/stellar/api";
import { NETWORKS, stroopsToXlm, type NetworkId } from "../lib/stellar/config";
import { Badge, Card, ErrorBox, Spinner, Stat, fmtNum, timeAgo } from "../components/ui";
import { evaluateGuard, fetchOracleQuotes, type OracleQuote } from "../lib/stellar/oracle";

const REFRESH_MS = 8000;

function fmtUsd(n: number): string {
  return "$" + n.toFixed(n < 1 ? 6 : 4);
}

import PreviewVideo from "../components/PreviewVideo";

export default function Overview({ network }: { network: NetworkId }) {
  const [ledgers, setLedgers] = useState<HorizonLedger[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<{ status: string; passphrase?: string; protocol?: string } | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [quotes, setQuotes] = useState<OracleQuote[]>([]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [rows, h] = await Promise.all([
          fetchRecentLedgers(network, 24, signal),
          fetchRpcHealth(network),
        ]);
        if (signal?.aborted) return;
        setLedgers(rows);
        setHealth({
          status: h.status,
          passphrase: h.networkPassphrase,
          protocol: h.protocolVersion,
        });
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
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      ctrl.abort();
      clearInterval(id);
      clearInterval(tick);
    };
  }, [load]);

  useEffect(() => {
    let alive = true;
    const loadQ = async () => {
      try {
        const q = await fetchOracleQuotes();
        if (alive) setQuotes(q);
      } catch {
        /* per-source failures are shown in the guard card */
      }
    };
    void loadQ();
    const id = setInterval(() => void loadQ(), 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const guard = useMemo(() => evaluateGuard(quotes, now), [quotes, now]);

  const stats = useMemo(() => {
    if (!ledgers.length) return null;
    const asc = [...ledgers].reverse();
    const intervals: number[] = [];
    for (let i = 1; i < asc.length; i++) {
      const a = asc[i - 1]!;
      const b = asc[i]!;
      intervals.push((new Date(b.closed_at).getTime() - new Date(a.closed_at).getTime()) / 1000);
    }
    const avgClose = intervals.length ? intervals.reduce((x, y) => x + y, 0) / intervals.length : 0;
    const totalTx = ledgers.reduce((s, l) => s + l.successful_transaction_count + l.failed_transaction_count, 0);
    const totalOps = ledgers.reduce((s, l) => s + l.operation_count, 0);
    const failed = ledgers.reduce((s, l) => s + l.failed_transaction_count, 0);
    const successRate = totalTx ? ((totalTx - failed) / totalTx) * 100 : 100;
    const windowSecs = intervals.reduce((x, y) => x + y, 0);
    const tps = windowSecs > 0 ? totalTx / windowSecs : 0;
    return { avgClose, totalTx, totalOps, successRate, tps, latest: ledgers[0]! };
  }, [ledgers]);

  const maxTx = useMemo(
    () => ledgers.reduce((m, l) => Math.max(m, l.successful_transaction_count + l.failed_transaction_count), 1),
    [ledgers]
  );

  if (loading && !ledgers.length) return <Spinner label="Reading the latest ledgers from Horizon…" />;
  if (error && !ledgers.length) return <ErrorBox message={error} />;

  const latest = stats?.latest;

  return (
    <div className="page">
      <PreviewVideo
        src="/previews/overview.mp4"
        poster="/previews/overview.jpg"
        title="8s preview · Network Pulse"
        caption="Animated preview — the dashboard below is live data, not a recording."
        reopenLabel="Watch the Network Pulse preview (8s)"
      />
      <div className="page-head">
        <div>
          <h1>Network Pulse</h1>
          <p className="page-sub">
            Live ledger activity on Stellar {network === "testnet" ? "testnet" : "mainnet"}, straight from
            Horizon + Soroban RPC. Auto-refreshes every 8s.
          </p>
        </div>
        <div className="head-actions">
          <span className="live-chip">
            <span className="live-dot" /> LIVE
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <div className="stat-grid">
        <Stat
          label="Latest ledger"
          mono
          value={latest ? `#${fmtNum(latest.sequence)}` : "—"}
          sub={latest ? `closed ${timeAgo(latest.closed_at, now)} · ${new Date(latest.closed_at).toLocaleTimeString()}` : undefined}
        />
        <Stat
          label="Avg. close time"
          value={stats ? `${stats.avgClose.toFixed(1)}s` : "—"}
          sub={stats ? `≈ ${stats.tps.toFixed(1)} tx/s over last ${ledgers.length} ledgers` : undefined}
        />
        <Stat
          label="Protocol / base fee"
          mono
          value={latest ? `v${latest.protocol_version}` : "—"}
          sub={latest ? `${stroopsToXlm(latest.base_fee_in_stroops)} XLM per op (100 stroops base)` : undefined}
        />
        <Stat
          label="Tx success rate"
          value={stats ? `${stats.successRate.toFixed(1)}%` : "—"}
          sub={stats ? `${fmtNum(stats.totalTx)} txs · ${fmtNum(stats.totalOps)} ops in window` : undefined}
        />
      </div>

      <Card>
        <div className="card-head">
          <h2><ShieldCheck size={16} /> Price Guard — XLM/USD oracle median</h2>
          {guard.status === "ok" ? (
            <Badge tone="ok">GUARDED</Badge>
          ) : guard.status === "diverged" ? (
            <Badge tone="warn">DIVERGED — REFUSE</Badge>
          ) : guard.status === "stale" ? (
            <Badge tone="warn">STALE</Badge>
          ) : (
            <Badge tone="danger">UNAVAILABLE</Badge>
          )}
        </div>
        {guard.median !== null ? (
          <>
            <div className="mono" style={{ fontSize: 24, fontWeight: 800 }}>
              {fmtUsd(guard.median)}{" "}
              <span className="muted" style={{ fontSize: 13 }}>
                median · max deviation {guard.maxDeviationPct?.toFixed(2)}%
              </span>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead>
                  <tr>
                    <th>Oracle</th>
                    <th>XLM/USD</th>
                    <th>vs median</th>
                    <th>Age</th>
                  </tr>
                </thead>
                <tbody>
                  {guard.quotes.map((q) => (
                    <tr key={q.source}>
                      <td>{q.source}</td>
                      <td className="mono-sm">{q.price !== null ? fmtUsd(q.price) : "—"}</td>
                      <td className="mono-sm">
                        {q.price !== null && guard.median
                          ? `${(((q.price - guard.median) / guard.median) * 100).toFixed(2)}%`
                          : "—"}
                      </td>
                      <td className="muted mono-sm">
                        {q.ok ? `${Math.max(0, Math.round((now - q.fetchedAt) / 1000))}s` : "failed"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Median of independent public oracles (CoinGecko, Binance, Kraken), refreshed every
              30s. The guard flags DIVERGED if any source deviates &gt;2% from the median, STALE if
              the newest quote is older than 2 minutes — the guard pattern lending apps rely on
              before trusting a price.
            </p>
          </>
        ) : (
          <p className="hint" style={{ marginTop: 0 }}>
            Oracle sources unreachable right now — retrying every 30s. Sentinel never invents a price.
          </p>
        )}
      </Card>

      <div className="two-col">
        <Card>
          <div className="card-head">
            <h2><Activity size={16} /> Transactions per ledger</h2>
            <Badge tone="accent">last {ledgers.length}</Badge>
          </div>
          <div className="bars" role="img" aria-label="Bar chart of transactions per ledger">
            {[...ledgers].reverse().map((l) => {
              const txs = l.successful_transaction_count + l.failed_transaction_count;
              const pct = Math.max(4, (txs / maxTx) * 100);
              return (
                <div
                  key={l.id}
                  className="bar-col"
                  title={`Ledger ${l.sequence}: ${txs} txs (${l.successful_transaction_count} ok, ${l.failed_transaction_count} failed), ${l.operation_count} ops`}
                >
                  <div className="bar" style={{ height: `${pct}%` }} />
                  <span className="bar-label">{l.sequence % 3 === 0 ? l.sequence : ""}</span>
                </div>
              );
            })}
          </div>
          <p className="hint">Hover a bar for per-ledger detail. Soroban invocations dominate testnet load right now.</p>
        </Card>

        <Card>
          <div className="card-head">
            <h2><Cpu size={16} /> RPC node</h2>
            <Badge tone={health?.status === "healthy" ? "ok" : "warn"}>{health?.status ?? "…"}</Badge>
          </div>
          <dl className="kv">
            <div><dt>Network</dt><dd>{network === "testnet" ? "Test SDF Network" : "Public Global Stellar Network"}</dd></div>
            <div><dt>Passphrase</dt><dd className="mono-sm">{health?.passphrase ?? "—"}</dd></div>
            <div><dt>Protocol</dt><dd className="mono-sm">{health?.protocol ? `v${health.protocol}` : latest ? `v${latest.protocol_version}` : "—"}</dd></div>
            <div><dt>Endpoint</dt><dd className="mono-sm">{new URL(NETWORKS[network].rpcUrl).host}</dd></div>
            <div><dt>Last refresh</dt><dd>{updatedAt ? `${timeAgo(new Date(updatedAt).toISOString(), now)}` : "—"}</dd></div>
          </dl>
          <p className="hint">
            Feature 1 of 3 — <strong>Network Pulse</strong>. Next: the Explorer and the live
            Soroban event Sentinel in the tabs above.
          </p>
        </Card>
      </div>

      <Card>
        <div className="card-head">
          <h2><Layers size={16} /> Recent ledgers</h2>
          <span className="hint-inline"><Clock3 size={13} /> closes every ~5s on Stellar</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ledger</th><th>Closed</th><th>Tx (ok / failed)</th><th>Ops</th><th>Fee pool (XLM)</th><th>Protocol</th>
              </tr>
            </thead>
            <tbody>
              {ledgers.slice(0, 12).map((l) => (
                <tr key={l.id}>
                  <td className="mono">#{fmtNum(l.sequence)}</td>
                  <td>{new Date(l.closed_at).toLocaleString()} <span className="muted">({timeAgo(l.closed_at, now)})</span></td>
                  <td className="mono">{l.successful_transaction_count} / {l.failed_transaction_count}</td>
                  <td className="mono">{l.operation_count}</td>
                  <td className="mono">{fmtNum(Math.round(Number(l.fee_pool)))}</td>
                  <td><Badge tone="neutral">v{l.protocol_version}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftRight, ExternalLink, Pause, Play, RefreshCw, Route, Search } from "lucide-react";
import { NETWORKS, shortId, type NetworkId } from "../lib/stellar/config";
import {
  BTC_EXPLORER,
  EVM_CHAINS,
  SOLANA_EXPLORER,
  SOLANA_USDC_MINT,
  STELLAR_USDC_ISSUER,
  detectLookupKind,
  fetchAllChainStatuses,
  fetchChainStatus,
  lookupBitcoinBalance,
  lookupEvmAddress,
  lookupEvmTx,
  lookupSolanaBalance,
  lookupStellarAccount,
  LOOKUP_KIND_LABEL,
  type ChainStatus,
  type EvmBalanceRow,
  type EvmTxHit,
} from "../lib/crosschain";
import { Badge, Card, CopyButton, Spinner, fmtNum } from "../components/ui";

type Result =
  | { kind: "evm-address"; address: string; rows: EvmBalanceRow[] }
  | { kind: "evm-tx"; hash: string; hits: EvmTxHit[] }
  | { kind: "solana"; address: string; sol: string }
  | { kind: "bitcoin"; address: string; btc: string }
  | { kind: "stellar"; address: string; xlm: string | null; usdc: string | null; subentries: number };

const EXAMPLES: { label: string; value: string }[] = [
  { label: "Example EVM wallet", value: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" },
  { label: "Example BTC address", value: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" },
  { label: "Example Stellar account", value: "GCJK26HEMS2SMUVIZBWUFM7R3WAYYK2N3NB6P3NTNO4DML36P4D5C5LB" },
];


export default function CrossChain({ network }: { network: NetworkId }) {
  const [statuses, setStatuses] = useState<ChainStatus[] | null>(null);
  const [paused, setPaused] = useState(false);
  const [query, setQuery] = useState("");
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [sourceId, setSourceId] = useState("ethereum");
  const [amount, setAmount] = useState("100");
  const [dest, setDest] = useState("");
  const timer = useRef<number | null>(null);

  const [retrying, setRetrying] = useState<string[]>([]);
  const [retryCounts, setRetryCounts] = useState<Record<string, number>>({});
  const mountedRef = useRef(true);
  const networkRef = useRef(network);
  networkRef.current = network;
  const loadSeq = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Fresh status set whenever the Stellar network toggle changes.
  useEffect(() => {
    setStatuses(null);
    setRetryCounts({});
    setRetrying([]);
  }, [network]);

  const loadStatuses = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const s = await fetchAllChainStatuses(network);
      if (mountedRef.current && seq === loadSeq.current) setStatuses(s);
    } catch {
      /* individual chain failures are reported per-card */
    }
  }, [network]);

  useEffect(() => {
    void loadStatuses();
    if (!paused) timer.current = window.setInterval(() => void loadStatuses(), 20000);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [loadStatuses, paused]);

  /** Refetch a single chain (its card's Retry button). Works while paused. */
  const retryChain = useCallback(async (id: string) => {
    const startedOn = networkRef.current;
    setRetrying((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setRetryCounts((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
    try {
      const fresh = await fetchChainStatus(id, startedOn);
      if (mountedRef.current && networkRef.current === startedOn) {
        setStatuses((prev) => (prev ? prev.map((x) => (x.id === id ? fresh : x)) : prev));
      }
    } finally {
      setRetrying((prev) => prev.filter((x) => x !== id));
    }
  }, []);

  const detected = detectLookupKind(query);
  const sourceChain = EVM_CHAINS.find((c) => c.id === sourceId);
  const isSolanaSource = sourceId === "solana";
  const sourceAsset = isSolanaSource ? SOLANA_USDC_MINT : (sourceChain?.usdcAddress ?? "");
  const sourceName = isSolanaSource ? "Solana" : (sourceChain?.name ?? "Ethereum");
  const amountNum = Number(amount);
  const amountValid = Number.isFinite(amountNum) && amountNum > 0;
  const destTrimmed = dest.trim();
  const destValid = /^G[A-Z2-7]{55}$/.test(destTrimmed);
  const failedChains = (statuses ?? []).filter((x) => !x.ok);

  async function retryFailed() {
    await Promise.all(failedChains.map((x) => retryChain(x.id)));
  }

  async function runLookup(raw: string) {
    const q = raw.trim();
    const kind = detectLookupKind(q);
    setError(null);
    setResult(null);
    if (kind === "unknown") {
      setError(LOOKUP_KIND_LABEL.unknown);
      return;
    }
    if (kind === "stellar-contract") {
      setError(
        "Contract (C…) lookups live on the Explorer tab — paste it there for full Soroban details. Use a G… account here."
      );
      return;
    }
    setLooking(true);
    try {
      if (kind === "evm-address") {
        setResult({ kind, address: q, rows: await lookupEvmAddress(q) });
      } else if (kind === "evm-tx") {
        setResult({ kind, hash: q, hits: await lookupEvmTx(q) });
      } else if (kind === "solana-address") {
        setResult({ kind: "solana", address: q, sol: await lookupSolanaBalance(q) });
      } else if (kind === "bitcoin-address") {
        setResult({ kind: "bitcoin", address: q, btc: await lookupBitcoinBalance(q) });
      } else {
        const r = await lookupStellarAccount(NETWORKS[network].horizonUrl, q);
        setResult({ kind: "stellar", address: q, ...r });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLooking(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Cross-Chain Watchdesk</h1>
          <p className="page-sub">
            Stellar in 2026 is connected — Axelar, Circle CCTP and LayerZero now move assets
            across chains. Sentinel watches Stellar natively; this panel extends the same
            read-only monitoring to the corridors users and USDC actually travel through:
            live chain status plus one lookup that reports an address everywhere at once.
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="btn"
            disabled={retrying.length > 0}
            onClick={() => {
              setRetryCounts({});
              void loadStatuses();
            }}
          >
            <RefreshCw size={15} /> Refresh all
          </button>
          <button type="button" className="btn" onClick={() => setPaused((p) => !p)}>
            {paused ? <Play size={15} /> : <Pause size={15} />} {paused ? "Resume" : "Pause"}
          </button>
        </div>
      </div>

      <div className="stream-status">
        <span className={`live-chip ${paused ? "paused" : ""}`}>
          <span className={`live-dot ${paused ? "off" : ""}`} />
          {paused ? "PAUSED" : "LIVE"}
        </span>
        <span className="muted mono-sm">
          {statuses
            ? `${statuses.filter((s) => s.ok).length}/${statuses.length} networks responding · refresh 20s`
            : "connecting to public RPCs…"}
        </span>
        {failedChains.length > 0 ? (
          <button
            type="button"
            className="btn btn-primary cc-retry-btn"
            disabled={retrying.length > 0}
            onClick={() => void retryFailed()}
          >
            <RefreshCw size={13} className={retrying.length > 0 ? "spin-icon" : ""} />
            {retrying.length > 0 ? "Retrying…" : `Retry failed (${failedChains.length})`}
          </button>
        ) : null}
      </div>

      {/* ---------- live status grid ---------- */}
      {statuses === null ? (
        <Spinner label="Reading chain heads from public RPCs…" />
      ) : (
        <div className="cc-grid">
          {statuses.map((s) => (
            <div className="stat" key={s.id}>
              <div className="cc-chain-head">
                <span className="cc-chain-name">
                  {s.name}
                  <span className="muted mono-sm">{s.symbol}</span>
                </span>
                {s.ok ? (
                  <Badge tone="ok">LIVE</Badge>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary cc-retry-btn"
                    disabled={retrying.includes(s.id)}
                    onClick={() => void retryChain(s.id)}
                    aria-label={`Retry ${s.name}`}
                    title="Refetch this chain only"
                  >
                    <RefreshCw size={13} className={retrying.includes(s.id) ? "spin-icon" : ""} />
                    {retrying.includes(s.id) ? "Retrying…" : "Retry"}
                  </button>
                )}
              </div>
              <div className="cc-height mono">
                {s.height !== null ? fmtNum(s.height) : "—"}
                <span className="cc-height-label"> {s.heightLabel}</span>
              </div>
              <div className="cc-meta">
                <span>{s.detail}</span>
                <span>
                  {s.latencyMs !== null ? `${s.latencyMs} ms RPC` : "no response yet"}
                  {!s.ok && retryCounts[s.id]
                    ? ` · tried ${retryCounts[s.id]}×`
                    : ""}
                  {!s.ok && paused ? " · auto-refresh paused — Retry still works" : ""}
                  {s.explorerUrl ? (
                    <a
                      className="cc-explorer"
                      href={s.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`Open ${s.name} explorer`}
                    >
                      <ExternalLink size={13} /> explorer
                    </a>
                  ) : null}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---------- universal lookup ---------- */}
      <Card>
        <div className="card-head">
          <h2>
            <Search size={16} /> One lookup, every chain
          </h2>
          <Badge tone="accent">native + USDC</Badge>
        </div>
        <form
          className="search-form"
          onSubmit={(e) => {
            e.preventDefault();
            void runLookup(query);
          }}
        >
          <div className="search-input-wrap">
            <span className="search-icon">
              <Search size={16} />
            </span>
            <input
              className="search-input"
              placeholder="0x address or tx hash · G… Stellar · Solana pubkey · BTC address"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={looking || !query.trim()}>
            {looking ? "Searching chains…" : "Look up everywhere"}
          </button>
        </form>
        <p className="hint">
          Detected: <span className="mono-sm">{LOOKUP_KIND_LABEL[detected]}</span>
        </p>
        <div className="example-row">
          <span className="muted">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              className="chip"
              onClick={() => {
                setQuery(ex.value);
                void runLookup(ex.value);
              }}
            >
              {ex.label}
            </button>
          ))}
        </div>

        {error ? (
          <div className="error-box" style={{ marginTop: 16 }}>
            <strong>Lookup failed.</strong>
            <span>{error}</span>
            {query.trim() ? (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={looking}
                  onClick={() => void runLookup(query)}
                >
                  <RefreshCw size={14} className={looking ? "spin-icon" : ""} />
                  {looking ? "Retrying…" : "Retry lookup"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {result?.kind === "evm-address" ? (
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Native balance</th>
                  <th>USDC balance</th>
                  <th>Explorer</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.chain.id}>
                    <td>
                      <strong>{r.chain.name}</strong>{" "}
                      <span className="muted mono-sm">{r.chain.symbol}</span>
                    </td>
                    <td className="mono-sm">{r.native ?? "—"}</td>
                    <td className="mono-sm">{r.usdc ?? "—"}</td>
                    <td>
                      <a
                        href={`${r.chain.explorerUrl}/address/${result.address}`}
                        target="_blank"
                        rel="noreferrer"
                        className="cc-explorer"
                      >
                        view <ExternalLink size={12} className="inline-icon" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              USDC read directly from each chain&apos;s Circle-issued native USDC contract via{" "}
              <span className="inline-code">eth_call balanceOf</span> — the same asset that
              reaches Stellar over CCTP.
            </p>
          </div>
        ) : null}

        {result?.kind === "evm-tx" ? (
          <div style={{ marginTop: 16 }}>
            {result.hits.length === 0 ? (
              <div className="error-box">
                <strong>Not found on tracked EVM chains.</strong>
                <span>
                  No transaction with this hash on Ethereum, Base, Arbitrum, Polygon or OP
                  Mainnet. It may be on an untracked chain or testnet.
                </span>
              </div>
            ) : (
              result.hits.map((h) => (
                <div className="signer-row" key={h.chain.id} style={{ marginBottom: 8 }}>
                  <strong>{h.chain.name}</strong>
                  <Badge tone={h.status === "success" ? "ok" : h.status === "failed" ? "danger" : "warn"}>
                    {h.status.toUpperCase()}
                  </Badge>
                  <span className="mono-sm">
                    {h.valueNative} {h.chain.symbol}
                  </span>
                  <span className="muted mono-sm">block {h.block !== null ? fmtNum(h.block) : "pending"}</span>
                  <span className="muted mono-sm">from {shortId(h.from, 8, 6)}</span>
                  <span className="muted mono-sm">to {h.to ? (h.to.startsWith("0x") ? shortId(h.to, 8, 6) : h.to) : "—"}</span>
                  {h.gasUsed ? <span className="muted mono-sm">gas {h.gasUsed}</span> : null}
                  <a
                    href={`${h.chain.explorerUrl}/tx/${result.hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="cc-explorer"
                  >
                    explorer <ExternalLink size={12} className="inline-icon" />
                  </a>
                </div>
              ))
            )}
          </div>
        ) : null}

        {result?.kind === "solana" ? (
          <dl className="kv" style={{ marginTop: 16 }}>
            <div>
              <dt>Solana address</dt>
              <dd className="mono-sm">
                {shortId(result.address, 12, 8)} <CopyButton text={result.address} label="" />
              </dd>
            </div>
            <div>
              <dt>SOL balance</dt>
              <dd className="mono">{result.sol} SOL</dd>
            </div>
            <div>
              <dt>Explorer</dt>
              <dd>
                <a href={`${SOLANA_EXPLORER}/address/${result.address}`} target="_blank" rel="noreferrer">
                  Solscan <ExternalLink size={12} className="inline-icon" />
                </a>
              </dd>
            </div>
          </dl>
        ) : null}

        {result?.kind === "bitcoin" ? (
          <dl className="kv" style={{ marginTop: 16 }}>
            <div>
              <dt>Bitcoin address</dt>
              <dd className="mono-sm">
                {shortId(result.address, 12, 8)} <CopyButton text={result.address} label="" />
              </dd>
            </div>
            <div>
              <dt>BTC balance</dt>
              <dd className="mono">{result.btc} BTC</dd>
            </div>
            <div>
              <dt>Explorer</dt>
              <dd>
                <a href={`${BTC_EXPLORER}/address/${result.address}`} target="_blank" rel="noreferrer">
                  mempool.space <ExternalLink size={12} className="inline-icon" />
                </a>
              </dd>
            </div>
          </dl>
        ) : null}

        {result?.kind === "stellar" ? (
          <dl className="kv" style={{ marginTop: 16 }}>
            <div>
              <dt>Stellar account ({network})</dt>
              <dd className="mono-sm">
                {shortId(result.address, 12, 8)} <CopyButton text={result.address} label="" />
              </dd>
            </div>
            <div>
              <dt>XLM balance</dt>
              <dd className="mono">{result.xlm ?? "—"}</dd>
            </div>
            <div>
              <dt>USDC balance</dt>
              <dd className="mono">{result.usdc ?? "no trustline / 0"}</dd>
            </div>
            <div>
              <dt>Subentries</dt>
              <dd className="mono">{result.subentries}</dd>
            </div>
          </dl>
        ) : null}
      </Card>


      {/* ---------- CCTP deposit corridor planner ---------- */}
      <Card>
        <div className="card-head">
          <h2>
            <Route size={16} /> Deposit USDC from any chain — CCTP corridor planner
          </h2>
          <Badge tone="warn">PLANNER · READ-ONLY</Badge>
        </div>
        <p className="hint" style={{ marginTop: 0 }}>
          Plan a Circle CCTP route that lands native USDC on Stellar: burn on the source chain,
          relay the attestation, mint <span className="inline-code">USDC:G…</span> on Stellar.
          Sentinel builds the route with every address spelled out — execution happens in your
          wallet / Circle App Kit, never with funds or keys here.
        </p>
        <div className="watch-row" style={{ marginTop: 12 }}>
          <select
            className="cc-select"
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            aria-label="Source chain"
          >
            {EVM_CHAINS.map((c) => (
              <option key={c.id} value={c.id}>
                From {c.name}
              </option>
            ))}
            <option value="solana">From Solana</option>
          </select>
          <input
            className="filter-input mono threshold-input"
            inputMode="decimal"
            placeholder="Amount (USDC)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-label="Amount in USDC"
          />
          <input
            className="filter-input mono"
            style={{ flex: 2 }}
            placeholder="Destination Stellar account (G…)"
            value={dest}
            onChange={(e) => setDest(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            aria-label="Destination Stellar account"
          />
        </div>
        <dl className="kv" style={{ marginTop: 14 }}>
          <div>
            <dt>1 · Burn on {sourceName}</dt>
            <dd className="mono-sm">
              {amountValid ? `${amountNum.toLocaleString("en-US")} USDC` : "—"} ·{" "}
              {shortId(sourceAsset, 10, 8)} <CopyButton text={sourceAsset} label="" />
            </dd>
          </div>
          <div>
            <dt>2 · Relay CCTP attestation</dt>
            <dd className="mono-sm">Circle Iris — burn → mint, same native USDC</dd>
          </div>
          <div>
            <dt>3 · Mint on Stellar to</dt>
            <dd className="mono-sm">
              {destValid ? `${shortId(destTrimmed, 10, 8)} ` : "your G… account (needs a USDC trustline)"}
              {destValid ? <CopyButton text={destTrimmed} label="" /> : null}
            </dd>
          </div>
          <div>
            <dt>Destination asset</dt>
            <dd className="mono-sm">
              USDC:{shortId(STELLAR_USDC_ISSUER, 6, 4)}{" "}
              <CopyButton text={`USDC:${STELLAR_USDC_ISSUER}`} label="" />
            </dd>
          </div>
        </dl>
        {destTrimmed && !destValid ? (
          <p className="field-error" style={{ marginTop: 8 }}>
            That destination doesn&apos;t look like a Stellar G… account yet.
          </p>
        ) : null}
        <p className="hint">
          Route it with{" "}
          <a href="https://developers.circle.com/cctp" target="_blank" rel="noreferrer">
            Circle CCTP docs / App Kit <ExternalLink size={12} className="inline-icon" />
          </a>{" "}
          · contracts per the{" "}
          <a href="https://developers.circle.com/stablecoins/usdc-contract-addresses" target="_blank" rel="noreferrer">
            USDC registry <ExternalLink size={12} className="inline-icon" />
          </a>{" "}
          · asset page on{" "}
          <a
            href={`https://stellar.expert/explorer/public/asset/USDC-${STELLAR_USDC_ISSUER}`}
            target="_blank"
            rel="noreferrer"
          >
            Stellar Expert <ExternalLink size={12} className="inline-icon" />
          </a>
          . Minted amount on Stellar equals amount burned (native USDC on both sides); costs are
          source-chain gas + attestation.
        </p>
      </Card>

      {/* ---------- USDC corridors ---------- */}
      <Card>
        <div className="card-head">
          <h2>
            <ArrowLeftRight size={16} /> USDC corridors into Stellar
          </h2>
          <a
            className="cc-explorer"
            href="https://developers.circle.com/stablecoins/usdc-contract-addresses"
            target="_blank"
            rel="noreferrer"
          >
            Circle contract registry <ExternalLink size={12} className="inline-icon" />
          </a>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Network</th>
                <th>USDC representation</th>
                <th>Contract / asset</th>
                <th>Rail</th>
              </tr>
            </thead>
            <tbody>
              {EVM_CHAINS.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                  </td>
                  <td className="mono-sm">USDC (ERC-20)</td>
                  <td className="mono-sm">
                    {shortId(c.usdcAddress, 10, 8)} <CopyButton text={c.usdcAddress} label="" />
                  </td>
                  <td className="muted">{c.rail}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>Solana</strong>
                </td>
                <td className="mono-sm">USDC (SPL mint)</td>
                <td className="mono-sm">
                  {shortId(SOLANA_USDC_MINT, 10, 8)} <CopyButton text={SOLANA_USDC_MINT} label="" />
                </td>
                <td className="muted">CCTP native USDC</td>
              </tr>
              <tr>
                <td>
                  <strong>Stellar</strong>
                </td>
                <td className="mono-sm">USDC (classic asset)</td>
                <td className="mono-sm">
                  USDC:{shortId(STELLAR_USDC_ISSUER, 6, 4)}{" "}
                  <CopyButton text={`USDC:${STELLAR_USDC_ISSUER}`} label="" />
                </td>
                <td className="muted">CCTP mint/burn destination on Stellar</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="hint">
          Addresses per Circle&apos;s official USDC contract registry. Sentinel is read-only
          here too — it reports balances and contracts, it never bridges, swaps, or holds keys.
          EVM/BTC/SOL panels read mainnet; the Stellar row follows the Testnet/Mainnet toggle.
        </p>
      </Card>

      <p className="hint" style={{ margin: 0 }}>
        Data via keyless public RPCs (PublicNode, Coinbase Base RPC, Arbitrum/Optimism public
        nodes, Polygon via PublicNode Bor with dRPC fallback, Solana via PublicNode with
        official Solana fallbacks, mempool.space, Horizon) — failed cards rotate to the
        next endpoint automatically. Figures can lag explorers
        by a block or two. Tip: compare Ethereum gas in gwei above against a Stellar ledger —
        that fee gap is the product story.
      </p>
    </div>
  );
}

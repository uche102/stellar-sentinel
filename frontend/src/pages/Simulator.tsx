import { useState, type FormEvent } from "react";
import { FlaskConical, Info, ShieldAlert } from "lucide-react";
import { simulatePayment, validateAccountId, type SimulationResult } from "../lib/stellar/simulate";
import { NETWORKS, type NetworkId } from "../lib/stellar/config";
import { Badge, Card, CopyButton, ErrorBox, Spinner, Stat, fmtNum } from "../components/ui";

const EXAMPLE_FROM = "GCJK26HEMS2SMUVIZBWUFM7R3WAYYK2N3NB6P3NTNO4DML36P4D5C5LB";

/**
 * Bonus core feature — transaction preparation & simulation via Soroban RPC
 * (simulateTransaction + prepareTransaction). Unsigned only: no secret keys.
 */
export default function Simulator({ network }: { network: NetworkId }) {
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [amount, setAmount] = useState("1");
  const [assetMode, setAssetMode] = useState<"native" | "custom">("native");
  const [assetCode, setAssetCode] = useState("USDC");
  const [assetIssuer, setAssetIssuer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    const srcErr = validateAccountId(source);
    if (srcErr) return setFieldError(`Source: ${srcErr}`);
    const dstErr = validateAccountId(destination);
    if (dstErr) return setFieldError(`Destination: ${dstErr}`);
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return setFieldError("Enter an amount greater than 0.");
    if (assetMode === "custom") {
      if (!assetCode.trim()) return setFieldError("Enter an asset code (e.g. USDC).");
      const issErr = validateAccountId(assetIssuer);
      if (issErr) return setFieldError(`Issuer: ${issErr}`);
    }
    setFieldError(null);
    setBusy(true);
    try {
      const res = await simulatePayment({
        network,
        source: source.trim(),
        destination: destination.trim(),
        amount: amount.trim(),
        assetCode: assetMode === "native" ? "XLM" : assetCode.trim(),
        assetIssuer: assetMode === "native" ? "" : assetIssuer.trim(),
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Transaction Simulator</h1>
          <p className="page-sub">
            Build an unsigned payment on {NETWORKS[network].label} and run it through Soroban RPC
            simulation to estimate the exact fee and resources before signing anything.
          </p>
        </div>
      </div>

      <div className="notice">
        <ShieldAlert size={16} />
        <span>
          Sentinel never asks for your secret key. Simulation runs on an <strong>unsigned</strong>{" "}
          transaction — nothing is submitted or broadcast.
        </span>
      </div>

      <div className="two-col">
        <Card>
          <form onSubmit={onSubmit} className="form">
            <label>
              <span>Source account (G…)</span>
              <input className="mono" value={source} onChange={(e) => setSource(e.target.value)} placeholder="G…" spellCheck={false} />
            </label>
            <label>
              <span>Destination (G…)</span>
              <input className="mono" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="G…" spellCheck={false} />
            </label>
            <label>
              <span>Amount</span>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="1.0" />
            </label>

            <div className="field">
              <span className="field-label">Asset</span>
              <div className="chip-row">
                <button type="button" className={`chip ${assetMode === "native" ? "chip-active" : ""}`} onClick={() => setAssetMode("native")}>XLM (native)</button>
                <button type="button" className={`chip ${assetMode === "custom" ? "chip-active" : ""}`} onClick={() => setAssetMode("custom")}>Custom asset</button>
              </div>
            </div>

            {assetMode === "custom" ? (
              <>
                <label>
                  <span>Asset code</span>
                  <input className="mono" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} placeholder="USDC" spellCheck={false} />
                </label>
                <label>
                  <span>Issuer (G…)</span>
                  <input className="mono" value={assetIssuer} onChange={(e) => setAssetIssuer(e.target.value)} placeholder="G…" spellCheck={false} />
                </label>
              </>
            ) : null}

            {fieldError ? <div className="field-error">{fieldError}</div> : null}

            <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>
              <FlaskConical size={15} /> {busy ? "Simulating…" : "Simulate transaction"}
            </button>

            {network === "testnet" ? (
              <button
                type="button"
                className="btn btn-ghost btn-wide"
                onClick={() => { setSource(EXAMPLE_FROM); setDestination(EXAMPLE_FROM); }}
              >
                Fill with an active testnet account
              </button>
            ) : null}
            <p className="hint">
              <Info size={13} className="inline-icon" /> The source must exist and be funded on this
              network. On testnet, fund a fresh account with Friendbot first.
            </p>
          </form>
        </Card>

        <div className="stack">
          {busy ? <Spinner label="Simulating via Soroban RPC (simulateTransaction)…" /> : null}
          {error ? <ErrorBox message={error} /> : null}

          {result ? (
            result.ok ? (
              <>
                <div className="stat-grid cols-2">
                  <Stat label="Simulation" value={<Badge tone="ok">FEASIBLE</Badge>} sub={`auth entries: ${result.authEntries}`} />
                  <Stat label="Estimated fee" mono value={`${result.feeXlm} XLM`} sub={`${fmtNum(Number(result.feeStroops))} stroops${result.resourceFeeStroops ? ` · incl. ${result.resourceFeeStroops} resource fee` : ""}`} />
                  {result.cpuInstructions !== undefined ? (
                    <Stat label="CPU instructions" mono value={fmtNum(result.cpuInstructions)} />
                  ) : null}
                  {result.memoryBytes !== undefined ? (
                    <Stat label="Memory (bytes)" mono value={fmtNum(result.memoryBytes)} />
                  ) : null}
                </div>
                <Card>
                  <div className="card-head">
                    <h2>Prepared transaction XDR</h2>
                    <CopyButton text={result.preparedXdr} label="Copy XDR" />
                  </div>
                  <pre className="code-block xdr">{result.preparedXdr}</pre>
                  <p className="hint">
                    This is what you'd sign in a wallet (e.g. Freighter) — the fee above is the
                    simulation-adjusted estimate from <code className="inline-code">prepareTransaction</code>.
                  </p>
                </Card>
              </>
            ) : (
              <Card>
                <div className="card-head"><h2>Simulation failed</h2><Badge tone="danger">ERROR</Badge></div>
                <p className="error-text">{result.error}</p>
                <p className="hint">Common causes: destination doesn't trust the asset, insufficient balance, or a merged/frozen account.</p>
              </Card>
            )
          ) : !busy && !error ? (
            <Card>
              <h2>What you get</h2>
              <ul className="feature-list">
                <li><strong>Estimated fee</strong> in XLM + stroops, after RPC resource pricing</li>
                <li><strong>CPU / memory</strong> footprint when the RPC reports Soroban data</li>
                <li><strong>Auth entries</strong> your wallet will need to sign</li>
                <li><strong>Prepared XDR</strong> ready to load into any Stellar wallet</li>
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

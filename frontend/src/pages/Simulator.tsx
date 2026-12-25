import { useState, type FormEvent } from "react";
import { FlaskConical, Info, Send, ShieldAlert } from "lucide-react";
import { simulatePayment, validateAccountId, type SimulationResult } from "../lib/stellar/simulate";
import { NETWORKS, shortId, type NetworkId } from "../lib/stellar/config";
import { sendSignedXdr } from "../lib/stellar/wallet";
import { Addr, Badge, Card, CopyButton, ErrorBox, Spinner, Stat, fmtNum } from "../components/ui";

const EXAMPLE_FROM = "GCJK26HEMS2SMUVIZBWUFM7R3WAYYK2N3NB6P3NTNO4DML36P4D5C5LB";

type SendPhase = "idle" | "signing" | "submitting" | "confirming" | "done" | "error";

/**
 * Transaction preparation, simulation AND submission.
 * Flow: build unsigned tx → simulateTransaction/prepareTransaction →
 * user signs in Freighter → sendTransaction → poll for confirmation.
 * Sentinel never sees a secret key.
 */
import PreviewVideo from "../components/PreviewVideo";

export default function Simulator({
  network,
  walletAddress,
  signTxXdr,
}: {
  network: NetworkId;
  walletAddress: string | null;
  signTxXdr: (xdr: string) => Promise<string>;
}) {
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

  const [sendPhase, setSendPhase] = useState<SendPhase>("idle");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);
  const [sentLedger, setSentLedger] = useState<number | null>(null);

  const sourceIsWallet = Boolean(walletAddress && source.trim() === walletAddress);
  const sending = sendPhase === "signing" || sendPhase === "submitting" || sendPhase === "confirming";

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setSendPhase("idle");
    setSendError(null);
    setSentHash(null);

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

  async function onSignAndSend() {
    if (!result?.ok || !result.preparedXdr) return;
    setSendError(null);
    setSentHash(null);
    try {
      setSendPhase("signing");
      const signedXdr = await signTxXdr(result.preparedXdr);
      setSendPhase("submitting");
      const sentPromise = sendSignedXdr(network, signedXdr);
      setSendPhase("confirming");
      const sent = await sentPromise;
      if (sent.status !== "SUCCESS") {
        throw new Error(`Transaction ended with status ${sent.status} (ledger ${sent.ledger}).`);
      }
      setSentHash(sent.hash);
      setSentLedger(sent.ledger);
      setSendPhase("done");
    } catch (err) {
      setSendPhase("error");
      setSendError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="page">
      <PreviewVideo
        src="/previews/simulator.mp4"
        poster="/previews/simulator.jpg"
        title="8s preview · Simulator"
        caption="Simulate first, sign in your wallet, send — the real tool is below."
        reopenLabel="Watch the Simulator preview (8s)"
      />
      <div className="page-head">
        <div>
          <h1>Transaction Simulator</h1>
          <p className="page-sub">
            Build an unsigned payment on {NETWORKS[network].label}, simulate it via Soroban RPC —
            then optionally sign &amp; send it with your wallet.
          </p>
        </div>
      </div>

      <div className="notice">
        <ShieldAlert size={16} />
        <span>
          Sentinel never asks for your secret key. Signing happens inside your wallet; Sentinel only
          exchanges unsigned/signed transaction XDR.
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
            {walletAddress ? (
              <button
                type="button"
                className="btn btn-ghost btn-wide"
                onClick={() => setSource(walletAddress)}
              >
                Use my wallet as source ({shortId(walletAddress, 6, 5)})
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

                <Card>
                  <div className="card-head">
                    <h2><Send size={16} /> Sign &amp; send</h2>
                    <Badge tone={walletAddress ? "ok" : "warn"}>{walletAddress ? "Wallet ready" : "Wallet required"}</Badge>
                  </div>
                  {!walletAddress ? (
                    <p className="hint">
                      Connect a wallet (top-right — Freighter, Albedo, xBull, Lobstr, Ledger…) to sign and broadcast.
                      Simulation above works without a wallet.
                    </p>
                  ) : !sourceIsWallet ? (
                    <p className="hint">
                      The source must be your connected wallet (<code className="inline-code">{shortId(walletAddress, 8, 6)}</code>).
                      Use “Use my wallet as source”, then simulate again.
                    </p>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-wide"
                        disabled={sending || sendPhase === "done"}
                        onClick={() => void onSignAndSend()}
                      >
                        <Send size={15} />{" "}
                        {sendPhase === "signing"
                          ? "Waiting for wallet signature…"
                          : sendPhase === "submitting"
                            ? "Submitting to network…"
                            : sendPhase === "confirming"
                              ? "Confirming on-chain…"
                              : sendPhase === "done"
                                ? "Transaction sent ✓"
                                : "Sign & send with your wallet"}
                      </button>
                      {sending ? <Spinner label="Broadcasting via Soroban RPC…" /> : null}
                      {sendPhase === "error" && sendError ? <div className="error-text">{sendError}</div> : null}
                      {sendPhase === "done" && sentHash ? (
                        <div className="send-success">
                          <Badge tone="ok">SUCCESS</Badge>
                          <span className="mono-sm">ledger #{sentLedger ? fmtNum(sentLedger) : "—"}</span>
                          <Addr value={sentHash} network={network} kind="tx" head={12} tail={8} />
                        </div>
                      ) : null}
                      <p className="hint">
                        Your wallet will prompt you to approve. Nothing is broadcast until you sign there.
                      </p>
                    </>
                  )}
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
                <li><strong>Sign &amp; send</strong> with your wallet once simulation passes</li>
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

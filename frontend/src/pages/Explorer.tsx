import { useState, type FormEvent } from "react";
import { Droplets, FileCode2, Hash, Search, UserRound } from "lucide-react";
import {
  Asset,
  BASE_FEE,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  fetchAccount,
  fetchContractEvents,
  fetchTransaction,
  type HorizonAccount,
  type TxInfo,
} from "../lib/stellar/api";
import type { DecodedEvent } from "../lib/stellar/decode";
import { NETWORKS, getRpc, shortId, stroopsToXlm, type NetworkId } from "../lib/stellar/config";
import { sendSignedXdr } from "../lib/stellar/wallet";
import { Addr, Badge, Card, EmptyState, ErrorBox, Spinner, Stat, fmtNum } from "../components/ui";

const EXAMPLE_ACCOUNT = "GCJK26HEMS2SMUVIZBWUFM7R3WAYYK2N3NB6P3NTNO4DML36P4D5C5LB";
const EXAMPLE_CONTRACT = "CAHSI7R7QBCAB4VBAGS6RHUJZCH27PASRIYKF3QY3SGHCI5B4QMWKWRY"; // testnet USDC SAC
const EXAMPLE_TX = "e801182bb37d96547aa6672127475e175b02164cb8de1dc022d702231ce30803";

type Result =
  | { type: "account"; account: HorizonAccount }
  | { type: "contract"; contractId: string; instance?: string; sacBalance?: string; events: DecodedEvent[] }
  | { type: "tx"; tx: TxInfo }
  | null;

function classifyInput(raw: string): { kind: "account" | "contract" | "tx"; value: string } | { error: string } {
  const v = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(v)) return { kind: "tx", value: v.toLowerCase() };
  if (StrKey.isValidEd25519PublicKey(v)) return { kind: "account", value: v };
  if (StrKey.isValidContract(v)) return { kind: "contract", value: v };
  return {
    error:
      "That doesn't look like a Stellar ID. Paste a G… account, a C… contract, or a 64-character transaction hash.",
  };
}

import PreviewVideo from "../components/PreviewVideo";

export default function Explorer({
  network,
  walletAddress,
  signTxXdr,
}: {
  network: NetworkId;
  walletAddress: string | null;
  signTxXdr: (xdr: string) => Promise<string>;
}) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<Result>(null);
  const [unfundedAccount, setUnfundedAccount] = useState<string | null>(null);
  const [funding, setFunding] = useState(false);
  const [fundMsg, setFundMsg] = useState<string | null>(null);

  async function runLookup(raw: string) {
    const parsed = classifyInput(raw);
    if ("error" in parsed) {
      setValidationError(parsed.error);
      setResult(null);
      return;
    }
    setValidationError(null);
    setError(null);
    setLoading(true);
    setResult(null);
    setUnfundedAccount(null);
    setFundMsg(null);
    try {
      if (parsed.kind === "account") {
        const account = await fetchAccount(network, parsed.value).catch((e) => {
          if (e instanceof Error && e.message === "not_found") {
            setUnfundedAccount(parsed.value);
            throw new Error(
              `Account ${parsed.value.slice(0, 10)}… doesn't exist on ${NETWORKS[network].label} yet. On testnet you can fund it with Friendbot.`
            );
          }
          throw e;
        });
        setResult({ type: "account", account });
      } else if (parsed.kind === "tx") {
        const tx = await fetchTransaction(network, parsed.value);
        setResult({ type: "tx", tx });
      } else {
        // Contract: instance info + SAC balance (best effort) + recent events
        let instance: string | undefined;
        let sacBalance: string | undefined;
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const inst: any = await (getRpc(network) as any).getContractInstance(parsed.value);
          instance = inst ? JSON.stringify(inst).slice(0, 4000) : undefined;
        } catch {
          /* not all contracts expose a readable instance via this call */
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const bal: any = await (getRpc(network) as any).getSACBalance(parsed.value);
          sacBalance = bal != null ? String(bal?.balance ?? bal) : undefined;
        } catch {
          /* not a Stellar Asset Contract */
        }
        let events: DecodedEvent[] = [];
        try {
          const latest = await getRpc(network).getLatestLedger();
          const res = await fetchContractEvents(
            network,
            { startLedger: Math.max(1, latest.sequence - 2000), contractIds: [parsed.value], limit: 25 },
            2
          );
          events = res.events.slice(-25).reverse();
        } catch {
          /* events are best-effort */
        }
        setResult({ type: "contract", contractId: parsed.value, instance, sacBalance, events });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void runLookup(query);
  }

  async function onFundAccount() {
    if (!unfundedAccount) return;
    setFunding(true);
    setFundMsg(null);
    try {
      await getRpc(network).requestAirdrop(unfundedAccount);
      setFundMsg(`Funded ${shortId(unfundedAccount)} with 10,000 testnet XLM via Friendbot.`);
      const addr = unfundedAccount;
      setUnfundedAccount(null);
      void runLookup(addr);
    } catch (e) {
      setFundMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setFunding(false);
    }
  }

  return (
    <div className="page">
      <PreviewVideo
        src="/previews/explorer.mp4"
        poster="/previews/explorer.jpg"
        title="8s preview · Explorer"
        caption="Accounts, contracts and transactions — the real lookup below is live."
        reopenLabel="Watch the Explorer preview (8s)"
      />
      <div className="page-head">
        <div>
          <h1>Account &amp; Contract Explorer</h1>
          <p className="page-sub">
            Feature 2 of 3 — look up any Stellar account (G…), Soroban contract (C…) or transaction
            hash on {NETWORKS[network].label}, validated client-side with StrKey checksums.
          </p>
        </div>
      </div>

      <Card>
        <form onSubmit={onSubmit} className="search-form">
          <div className="search-input-wrap">
            <Search size={16} className="search-icon" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="G… account, C… contract, or 64-char transaction hash"
              className="search-input mono"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading || !query.trim()}>
            Look up
          </button>
        </form>
        {validationError ? <div className="field-error">{validationError}</div> : null}
        <div className="example-row">
          <span className="muted">Try:</span>
          {network === "testnet" ? (
            <>
              <button type="button" className="chip" onClick={() => { setQuery(EXAMPLE_ACCOUNT); void runLookup(EXAMPLE_ACCOUNT); }}>Active testnet account</button>
              <button type="button" className="chip" onClick={() => { setQuery(EXAMPLE_CONTRACT); void runLookup(EXAMPLE_CONTRACT); }}>USDC SAC contract</button>
              <button type="button" className="chip" onClick={() => { setQuery(EXAMPLE_TX); void runLookup(EXAMPLE_TX); }}>Recent tx</button>
            </>
          ) : (
            <span className="muted">paste any mainnet G… / C… / tx hash above</span>
          )}
        </div>
      </Card>

      {loading ? <Spinner label="Querying Horizon / Soroban RPC…" /> : null}
      {error ? <ErrorBox message={error} /> : null}

      {error && unfundedAccount && network === "testnet" ? (
        <Card>
          <div className="card-head">
            <h2><Droplets size={16} /> Fund this testnet account</h2>
            <Badge tone="warn">not funded yet</Badge>
          </div>
          <p className="hint" style={{ marginTop: 0 }}>
            This account doesn't exist on testnet yet. Friendbot can airdrop it 10,000 XLM so you
            can look it up, simulate from it, or sign with it after connecting a wallet.
          </p>
          <button type="button" className="btn btn-primary" disabled={funding} onClick={() => void onFundAccount()}>
            <Droplets size={15} /> {funding ? "Funding via Friendbot…" : "Fund with Friendbot"}
          </button>
          {fundMsg ? <p className="hint">{fundMsg}</p> : null}
        </Card>
      ) : null}

      {result?.type === "account" && (
        <AccountResult
          network={network}
          account={result.account}
          walletAddress={walletAddress}
          signTxXdr={signTxXdr}
          onRefresh={() => void runLookup(result.account.account_id)}
        />
      )}
      {result?.type === "contract" && <ContractResult network={network} result={result} />}
      {result?.type === "tx" && <TxResult network={network} tx={result.tx} />}

      {!loading && !error && !result ? (
        <EmptyState title="Nothing looked up yet">
          Search for an account to see balances, trustlines, signers and thresholds — or a contract to
          see its instance, SAC balance and the latest events it emitted.
        </EmptyState>
      ) : null}
    </div>
  );
}

function AccountResult({
  network,
  account,
  walletAddress,
  signTxXdr,
  onRefresh,
}: {
  network: NetworkId;
  account: HorizonAccount;
  walletAddress: string | null;
  signTxXdr: (xdr: string) => Promise<string>;
  onRefresh: () => void;
}) {
  const native = account.balances.find((b) => b.asset_type === "native");
  const credit = account.balances.filter((b) => b.asset_type !== "native");
  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="Account" value={<Addr value={account.account_id} network={network} kind="account" />} />
        <Stat label="XLM balance" mono value={native ? `${fmtNum(Number(native.balance))} XLM` : "0 XLM"} sub={`sequence ${account.sequence}`} />
        <Stat label="Subentries" mono value={fmtNum(account.subentry_count)} sub={`${credit.length} trustline${credit.length === 1 ? "" : "s"}`} />
        <Stat
          label="Signers / thresholds"
          mono
          value={`${account.signers.length} signer${account.signers.length === 1 ? "" : "s"}`}
          sub={`low ${account.thresholds.low_threshold} · med ${account.thresholds.med_threshold} · high ${account.thresholds.high_threshold}`}
        />
      </div>

      {walletAddress && walletAddress === account.account_id ? (
        <TrustlineAction
          network={network}
          walletAddress={walletAddress}
          signTxXdr={signTxXdr}
          onDone={onRefresh}
        />
      ) : null}

      <div className="two-col">
        <Card>
          <div className="card-head">
            <h2><UserRound size={16} /> Balances &amp; trustlines</h2>
            <Badge tone="accent">{account.balances.length} assets</Badge>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Asset</th><th>Balance</th><th>Limit</th><th>Authorized</th></tr></thead>
              <tbody>
                {account.balances.map((b, i) => (
                  <tr key={i}>
                    <td className="mono">
                      {b.asset_code ?? "XLM (native)"}
                      {b.asset_issuer ? (
                        <> <span className="muted">· {b.asset_issuer.slice(0, 6)}…{b.asset_issuer.slice(-4)}</span></>
                      ) : null}
                    </td>
                    <td className="mono">{b.balance}</td>
                    <td className="mono">{b.limit ?? "—"}</td>
                    <td>{b.is_authorized === undefined ? "—" : b.is_authorized ? <Badge tone="ok">yes</Badge> : <Badge tone="danger">no</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <div className="card-head"><h2>Security posture</h2></div>
          <dl className="kv">
            <div><dt>Home domain</dt><dd>{account.home_domain || "—"}</dd></div>
            <div><dt>Master weight</dt><dd className="mono-sm">{account.master_key_weight}</dd></div>
            <div><dt>Auth required</dt><dd>{account.flags.auth_required ? "yes" : "no"}</dd></div>
            <div><dt>Auth revocable</dt><dd>{account.flags.auth_revocable ? "yes" : "no"}</dd></div>
            <div><dt>Auth immutable</dt><dd>{account.flags.auth_immutable ? "yes" : "no"}</dd></div>
            <div><dt>Clawback</dt><dd>{account.flags.auth_clawback_enabled ? "enabled" : "—"}</dd></div>
            <div><dt>Last modified</dt><dd className="mono-sm">ledger {account.last_modified_ledger ?? "—"}</dd></div>
          </dl>
          <div className="card-head" style={{ marginTop: 18 }}>
            <h2>Signers</h2><Badge tone="neutral">{account.signers.length}</Badge>
          </div>
          <div className="signer-list">
            {account.signers.map((s, i) => (
              <div key={i} className="signer-row">
                <code className="mono-sm">{s.key.length > 20 ? `${s.key.slice(0, 12)}…${s.key.slice(-8)}` : s.key}</code>
                <Badge tone="accent">w={s.weight}</Badge>
                <span className="muted">{s.type}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function ContractResult({
  network,
  result,
}: {
  network: NetworkId;
  result: Extract<Result, { type: "contract" }>;
}) {
  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="Contract" value={<Addr value={result.contractId} network={network} kind="contract" />} sub="Soroban smart contract (C…)" />
        <Stat label="SAC balance" mono value={result.sacBalance ?? "—"} sub={result.sacBalance ? "Stellar Asset Contract balance" : "not a token (SAC) contract"} />
        <Stat label="Recent events" mono value={fmtNum(result.events.length)} sub="from the last ~2000 ledgers" />
      </div>

      <Card>
        <div className="card-head">
          <h2><FileCode2 size={16} /> Latest events from this contract</h2>
          <Badge tone="accent">decoded live</Badge>
        </div>
        {result.events.length ? (
          <ul className="event-mini-list">
            {result.events.map((e) => (
              <li key={e.id} className="event-mini">
                <Badge tone={e.kind === "transfer" ? "ok" : e.kind === "burn" || e.kind === "clawback" ? "danger" : "neutral"}>{e.eventName}</Badge>
                <span className="event-mini-summary">{e.summary}</span>
                <span className="muted mono-sm">ledger {fmtNum(e.ledger)}</span>
                <Addr value={e.txHash} network={network} kind="tx" head={8} tail={6} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No contract events in the RPC retention window for this contract (or it hasn't emitted events recently).</p>
        )}
      </Card>

      {result.instance ? (
        <Card>
          <div className="card-head"><h2>Contract instance (raw)</h2></div>
          <pre className="code-block">{result.instance}</pre>
        </Card>
      ) : (
        <p className="hint">No readable contract instance returned by the RPC for this ID on {NETWORKS[network].label}.</p>
      )}
    </div>
  );
}

function TxResult({ network, tx }: { network: NetworkId; tx: TxInfo }) {
  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="Transaction" value={<Addr value={tx.hash} network={network} kind="tx" head={12} tail={8} />} sub={tx.createdAt ? new Date(tx.createdAt).toLocaleString() : undefined} />
        <Stat label="Status" value={<Badge tone={tx.success ? "ok" : "danger"}>{tx.status}</Badge>} sub={`ledger #${fmtNum(tx.ledger)}`} />
        <Stat label="Fee charged" mono value={`${stroopsToXlm(tx.feeCharged)} XLM`} sub={`${fmtNum(Number(tx.feeCharged))} stroops`} />
        <Stat label="Operations" mono value={fmtNum(tx.operationCount)} sub={tx.operationTypes.join(", ") || "—"} />
      </div>
      {tx.sourceAccount ? (
        <Card>
          <div className="card-head"><h2><Hash size={16} /> Source account</h2></div>
          <Addr value={tx.sourceAccount} network={network} kind="account" head={16} tail={12} />
        </Card>
      ) : null}
    </div>
  );
}

/** Add a trustline for the connected wallet's own account (Wallet-signed). */
function TrustlineAction({
  network,
  walletAddress,
  signTxXdr,
  onDone,
}: {
  network: NetworkId;
  walletAddress: string;
  signTxXdr: (xdr: string) => Promise<string>;
  onDone: () => void;
}) {
  const [code, setCode] = useState("");
  const [issuer, setIssuer] = useState("");
  const [phase, setPhase] = useState<"idle" | "signing" | "sending" | "done" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    const iss = issuer.trim();
    if (!/^[A-Z0-9]{1,12}$/.test(c)) {
      setPhase("error");
      setMsg("Asset code must be 1–12 alphanumeric characters (e.g. USDC).");
      return;
    }
    if (!StrKey.isValidEd25519PublicKey(iss)) {
      setPhase("error");
      setMsg("Enter a valid issuer account (G…).");
      return;
    }
    setMsg(null);
    try {
      setPhase("signing");
      const src = await getRpc(network).getAccount(walletAddress);
      const tx = new TransactionBuilder(src, {
        fee: BASE_FEE,
        networkPassphrase: NETWORKS[network].passphrase,
      })
        .addOperation(
          Operation.changeTrust({
            asset: new Asset(c, iss),
            limit: "9223372036854775807",
          })
        )
        .setTimeout(300)
        .build();
      const signed = await signTxXdr(tx.toXDR());
      setPhase("sending");
      const sent = await sendSignedXdr(network, signed);
      if (sent.status !== "SUCCESS") {
        throw new Error(`changeTrust ended with status ${sent.status}.`);
      }
      setPhase("done");
      setMsg(`Trustline for ${c} added in ledger ${fmtNum(sent.ledger)} (tx ${shortId(sent.hash, 8, 6)}).`);
      onDone();
    } catch (err) {
      setPhase("error");
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }

  const busy = phase === "signing" || phase === "sending";

  return (
    <Card>
      <div className="card-head">
        <h2><UserRound size={16} /> This is your wallet — add a trustline</h2>
        <Badge tone={phase === "done" ? "ok" : "accent"}>{phase === "done" ? "done" : "Wallet-signed"}</Badge>
      </div>
      <form onSubmit={(e) => void submit(e)} className="form">
        <div className="two-col">
          <label>
            <span>Asset code</span>
            <input className="mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="USDC" spellCheck={false} />
          </label>
          <label>
            <span>Issuer (G…)</span>
            <input className="mono" value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="G…" spellCheck={false} />
          </label>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {phase === "signing" ? "Waiting for wallet…" : phase === "sending" ? "Submitting…" : `Add ${code.trim().toUpperCase() || "asset"} trustline (max limit)`}
        </button>
        {msg ? <div className={phase === "error" ? "field-error" : "hint"}>{msg}</div> : null}
        <p className="hint">A trustline lets your account hold this asset. Your wallet signs; Sentinel never sees keys. Cost: one-time reserve (0.5 XLM per subentry).</p>
      </form>
    </Card>
  );
}

import { useState } from "react";
import { AlertTriangle, LogOut, Wallet } from "lucide-react";
import { shortId, type NetworkId } from "../lib/stellar/config";

interface Props {
  network: NetworkId;
  address: string | null;
  /** Network the wallet session was established on (for mismatch warning). */
  connectedNetwork: NetworkId | null;
  onConnect: () => Promise<void>;
  onDisconnect: () => void;
}

export default function WalletButton({
  network,
  address,
  connectedNetwork,
  onConnect,
  onDisconnect,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!address) {
    return (
      <span className="wallet-connect-wrap">
        <button
          type="button"
          className="btn btn-primary wallet-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConnect();
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          }}
          title="Freighter, Albedo, xBull, Lobstr, Ledger & more via Stellar Wallets Kit"
        >
          <Wallet size={15} /> {busy ? "Connecting…" : "Connect wallet"}
        </button>
        {error ? <span className="wallet-inline-error" title={error}>{error}</span> : null}
      </span>
    );
  }

  const mismatch = connectedNetwork !== null && connectedNetwork !== network;

  return (
    <div className="wallet-chip" title={address}>
      <span className="mono-sm">{shortId(address, 6, 5)}</span>
      {mismatch ? (
        <span
          className="wallet-warn"
          title={`Wallet connected on ${connectedNetwork}, app showing ${network} — signing will switch the kit to the app network; also check your wallet's own network setting.`}
        >
          <AlertTriangle size={13} /> {connectedNetwork} ≠ app {network}
        </span>
      ) : null}
      <button
        type="button"
        className="copy-btn"
        onClick={onDisconnect}
        title="Disconnect wallet"
      >
        <LogOut size={13} />
      </button>
    </div>
  );
}

import { useEffect, useState } from "react";
import { AlertTriangle, LogOut, Wallet } from "lucide-react";
import { NETWORKS, shortId, type NetworkId } from "../lib/stellar/config";
import { freighterAvailable, walletNetworkPassphrase } from "../lib/stellar/wallet";

interface Props {
  network: NetworkId;
  address: string | null;
  onConnect: () => Promise<void>;
  onDisconnect: () => void;
}

export default function WalletButton({ network, address, onConnect, onDisconnect }: Props) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [walletPassphrase, setWalletPassphrase] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void freighterAvailable().then((ok) => {
      if (alive) setAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!address) {
      setWalletPassphrase(null);
      return;
    }
    let alive = true;
    void walletNetworkPassphrase().then((p) => {
      if (alive) setWalletPassphrase(p);
    });
    return () => {
      alive = false;
    };
  }, [address, network]);

  if (available === false) {
    return (
      <a
        className="btn btn-ghost wallet-btn"
        href="https://freighter.app/"
        target="_blank"
        rel="noreferrer"
        title="Install the Freighter wallet extension to sign transactions"
      >
        <Wallet size={15} /> Get Freighter
      </a>
    );
  }

  if (!address) {
    return (
      <button
        type="button"
        className="btn btn-primary wallet-btn"
        disabled={busy || available === null}
        onClick={async () => {
          setBusy(true);
          try {
            await onConnect();
          } catch {
            /* error surfaced by App-level handler state */
          } finally {
            setBusy(false);
          }
        }}
      >
        <Wallet size={15} /> {busy ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  const mismatch =
    walletPassphrase !== null && walletPassphrase !== NETWORKS[network].passphrase;

  return (
    <div className="wallet-chip" title={address}>
      <span className="mono-sm">{shortId(address, 6, 5)}</span>
      {mismatch ? (
        <span className="wallet-warn" title="Freighter is on a different network than the app — switch it in Freighter">
          <AlertTriangle size={13} /> network mismatch
        </span>
      ) : null}
      <button type="button" className="copy-btn" onClick={onDisconnect} title="Disconnect (local only — also revoke in Freighter)">
        <LogOut size={13} />
      </button>
    </div>
  );
}

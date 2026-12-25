import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Boxes, FlaskConical, Radar, ScanSearch, ShieldCheck } from "lucide-react";
import Overview from "./pages/Overview";
import WalletButton from "./components/WalletButton";
import { NETWORKS, type NetworkId } from "./lib/stellar/config";
import { connectedAddress, connectWallet, freighterAvailable, signXdr } from "./lib/stellar/wallet";
import { Spinner } from "./components/ui";

const Explorer = lazy(() => import("./pages/Explorer"));
const Events = lazy(() => import("./pages/Events"));
const Simulator = lazy(() => import("./pages/Simulator"));

type Tab = "overview" | "explorer" | "events" | "simulator";

const TABS: { id: Tab; label: string; icon: typeof Radar; blurb: string }[] = [
  { id: "overview", label: "Network Pulse", icon: Radar, blurb: "Live ledgers" },
  { id: "explorer", label: "Explorer", icon: ScanSearch, blurb: "Accounts · contracts · txs" },
  { id: "events", label: "Event Sentinel", icon: Boxes, blurb: "Live events + alerts" },
  { id: "simulator", label: "Simulator", icon: FlaskConical, blurb: "Simulate, sign & send" },
];

function tabFromHash(): Tab {
  const h = window.location.hash.replace("#", "");
  return TABS.some((t) => t.id === h) ? (h as Tab) : "overview";
}

export default function App() {
  const [tab, setTab] = useState<Tab>(() => tabFromHash());
  const [network, setNetwork] = useState<NetworkId>("testnet");
  const [wallet, setWallet] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Restore an already-approved Freighter connection on load.
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (await freighterAvailable()) {
        const addr = await connectedAddress();
        if (alive && addr) setWallet(addr);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleConnect = useCallback(async () => {
    setWalletError(null);
    try {
      const address = await connectWallet();
      setWallet(address);
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    setWallet(null);
    setWalletError(null);
  }, []);

  /** Sign XDR with Freighter for the currently selected app network. */
  const signTxXdr = useCallback(
    async (xdr: string) => {
      return signXdr(xdr, NETWORKS[network].passphrase, wallet ?? undefined);
    },
    [network, wallet]
  );

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function go(next: Tab) {
    setTab(next);
    window.location.hash = next;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><ShieldCheck size={20} /></div>
          <div>
            <div className="brand-name">Stellar Sentinel</div>
            <div className="brand-sub">Soroban observability &amp; security monitoring</div>
          </div>
        </div>

        <div className="topbar-right">
          <div className="network-toggle" role="group" aria-label="Network">
            {(["testnet", "mainnet"] as NetworkId[]).map((n) => (
              <button
                key={n}
                type="button"
                className={network === n ? "net-btn active" : "net-btn"}
                onClick={() => setNetwork(n)}
              >
                {n === "testnet" ? "Testnet" : "Mainnet"}
              </button>
            ))}
          </div>
          <span className="live-chip"><span className="live-dot" />{network === "testnet" ? "TESTNET" : "MAINNET"}</span>
          <WalletButton
            network={network}
            address={wallet}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
          />
        </div>
      </header>

      {walletError ? (
        <div className="wallet-error-bar" role="alert">
          Wallet: {walletError}
        </div>
      ) : null}

      <nav className="tabbar" aria-label="Primary">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              className={`tab ${tab === t.id ? "active" : ""}`}
              onClick={() => go(t.id)}
            >
              <Icon size={16} />
              <span className="tab-text">
                <span>{t.label}</span>
                <small>{t.blurb}</small>
              </span>
            </button>
          );
        })}
      </nav>

      <main className="main">
        {tab === "overview" && <Overview network={network} />}
        <Suspense fallback={<Spinner label="Loading…" />}>
          {tab === "explorer" && (
            <Explorer network={network} walletAddress={wallet} signTxXdr={signTxXdr} />
          )}
          {tab === "events" && <Events network={network} />}
          {tab === "simulator" && (
            <Simulator network={network} walletAddress={wallet} signTxXdr={signTxXdr} />
          )}
        </Suspense>
      </main>

      <footer className="footer">
        <span>Stellar Sentinel · open-source monitoring for Soroban contracts</span>
        <span className="muted">
          Data: Soroban RPC + Horizon ({network === "testnet" ? "testnet" : "mainnet"}) · Signing:
          Freighter wallet only — no secret keys in Sentinel · Not affiliated with SDF
        </span>
      </footer>
    </div>
  );
}

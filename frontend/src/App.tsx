import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Boxes, FlaskConical, Network, Radar, ScanSearch } from "lucide-react";
import Overview from "./pages/Overview";
import WalletButton from "./components/WalletButton";
import Background from "./components/Background";
import CursorBot from "./components/CursorBot";
import { NETWORKS, type NetworkId } from "./lib/stellar/config";
import {
  connectWallet,
  disconnectWallet,
  initWalletKit,
  networkIdFromPassphrase,
  onWalletState,
  signXdr,
} from "./lib/stellar/wallet";
import { Spinner } from "./components/ui";

const Explorer = lazy(() => import("./pages/Explorer"));
const Events = lazy(() => import("./pages/Events"));
const Simulator = lazy(() => import("./pages/Simulator"));
const CrossChain = lazy(() => import("./pages/CrossChain"));

type Tab = "overview" | "explorer" | "events" | "crosschain" | "simulator";

const TABS: { id: Tab; label: string; icon: typeof Radar; blurb: string }[] = [
  { id: "overview", label: "Network Pulse", icon: Radar, blurb: "Live ledgers" },
  { id: "explorer", label: "Explorer", icon: ScanSearch, blurb: "Accounts · contracts · txs" },
  { id: "events", label: "Event Sentinel", icon: Boxes, blurb: "Live events + alerts" },
  { id: "crosschain", label: "Cross-Chain", icon: Network, blurb: "EVM · BTC · SOL · USDC corridors" },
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
  const [walletNetwork, setWalletNetwork] = useState<NetworkId | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Restore any previous wallet session via Stellar Wallets Kit state,
  // and keep React state in sync with connect/disconnect/account switches.
  useEffect(() => {
    void initWalletKit().catch(() => {});
    const off = onWalletState((address, passphrase) => {
      setWallet(address);
      setWalletNetwork(address && passphrase ? networkIdFromPassphrase(passphrase) : null);
    });
    return off;
  }, []);

  // Subtle magnetic pull: buttons/tabs/chips lean a few px toward the
  // cursor while hovered, then settle back. Reduced-motion safe.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const SEL = ".btn, .tab, .chip, .net-btn";
    let active: HTMLElement | null = null;
    const clear = (el: HTMLElement) => {
      el.style.transform = "";
    };
    const onMove = (e: MouseEvent) => {
      const t = (e.target as HTMLElement)?.closest?.(SEL) as HTMLElement | null;
      if (active && active !== t) {
        clear(active);
        active = null;
      }
      if (!t) return;
      const r = t.getBoundingClientRect();
      if (!r.width) return;
      const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const mx = Math.max(-1, Math.min(1, dx)) * 3;
      const my = Math.max(-1, Math.min(1, dy)) * 2;
      t.style.transform = `translate(${mx.toFixed(1)}px, ${my.toFixed(1)}px)`;
      active = t;
    };
    const onOut = (e: MouseEvent) => {
      const t = (e.target as HTMLElement)?.closest?.(SEL) as HTMLElement | null;
      if (t && !(e.relatedTarget instanceof Node && t.contains(e.relatedTarget))) {
        clear(t);
        if (active === t) active = null;
      }
    };
    document.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseout", onOut, { passive: true });
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseout", onOut);
      if (active) clear(active);
    };
  }, []);

  const handleConnect = useCallback(async () => {
    setWalletError(null);
    try {
      const address = await connectWallet(network);
      setWallet(address);
      setWalletNetwork(network);
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
    }
  }, [network]);

  const handleDisconnect = useCallback(() => {
    void disconnectWallet();
    setWallet(null);
    setWalletNetwork(null);
    setWalletError(null);
  }, []);

  /** Sign XDR with the connected wallet (any Stellar Wallets Kit wallet). */
  const signTxXdr = useCallback(
    async (xdr: string) => {
      return signXdr(xdr, network, wallet ?? undefined);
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
      <Background />
      <CursorBot />
      <header className="topbar">
        <div className="brand">
          <img className="brand-logo" src="/logo.svg" alt="Stellar Sentinel logo" />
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
            connectedNetwork={walletNetwork}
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
          {tab === "crosschain" && <CrossChain network={network} />}
          {tab === "simulator" && (
            <Simulator network={network} walletAddress={wallet} signTxXdr={signTxXdr} />
          )}
        </Suspense>
      </main>

      <footer className="footer">
        <span>Stellar Sentinel · open-source monitoring for Soroban contracts</span>
        <span className="muted">
          Data: Soroban RPC + Horizon ({network === "testnet" ? "testnet" : "mainnet"}) · Signing:
          your wallet via Stellar Wallets Kit — no secret keys in Sentinel · Cross-chain data via public RPCs · Not affiliated with SDF
        </span>
      </footer>
    </div>
  );
}

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Boxes, Coins, FlaskConical, Network, Radar, ScanSearch } from "lucide-react";
import Overview from "./pages/Overview";
import WalletButton from "./components/WalletButton";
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
const AgentPayments = lazy(() => import("./pages/AgentPayments"));

type Tab = "overview" | "explorer" | "events" | "crosschain" | "agents" | "simulator";

const TABS: { id: Tab; label: string; icon: typeof Radar; blurb: string }[] = [
  { id: "overview", label: "Network Pulse", icon: Radar, blurb: "Live ledgers" },
  { id: "explorer", label: "Explorer", icon: ScanSearch, blurb: "Accounts · contracts · txs" },
  { id: "events", label: "Event Sentinel", icon: Boxes, blurb: "Live events + alerts" },
  { id: "crosschain", label: "Cross-Chain", icon: Network, blurb: "EVM · BTC · SOL · USDC corridors" },
  { id: "agents", label: "Agent Payments", icon: Coins, blurb: "x402 · MPP machine payments" },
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
                data-tip={
                  n === "testnet"
                    ? "Testnet: safe sandbox with free test XLM from Friendbot."
                    : "Mainnet: real network, real XLM — look carefully before signing anything."
                }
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
              data-tip={`${t.label} — ${t.blurb}`}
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
          {tab === "agents" && <AgentPayments network={network} />}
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

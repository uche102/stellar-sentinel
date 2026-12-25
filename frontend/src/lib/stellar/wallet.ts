import { Buffer } from "buffer";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORKS, getRpc, type NetworkId } from "./config";

// Wallet-kit modules (freighter/varial, xbull, ledger…) reference Node's
// global `Buffer` at import time. Polyfill before any dynamic import below.
if (typeof globalThis.Buffer === "undefined") {
  globalThis.Buffer = Buffer;
}

/**
 * Multi-wallet support via Stellar Wallets Kit (@creit.tech/stellar-wallets-kit):
 * Freighter, Albedo, xBull, Hana, Rabet, Lobstr, Ledger (+ generic
 * WalletConnect when VITE_WC_PROJECT_ID is configured). One connect modal,
 * one signing API — Sentinel never sees secret keys; users sign in their
 * wallet (extension popup, Albedo web flow, Lobstr QR, Ledger device…).
 *
 * The kit is lazy-loaded (dynamic import) so its weight only downloads when
 * the user actually connects/signs.
 */

type KitModule = typeof import("@creit.tech/stellar-wallets-kit");
let kitPromise: Promise<KitModule> | null = null;

function toKitNetwork(kit: KitModule, network: NetworkId) {
  return network === "mainnet" ? kit.Networks.PUBLIC : kit.Networks.TESTNET;
}

export function networkIdFromPassphrase(passphrase: string): NetworkId {
  return passphrase === NETWORKS.mainnet.passphrase ? "mainnet" : "testnet";
}

async function loadKit(): Promise<KitModule> {
  if (!kitPromise) {
    kitPromise = (async () => {
      const kit = await import("@creit.tech/stellar-wallets-kit");
      const [
        { FreighterModule },
        { AlbedoModule },
        { xBullModule },
        { HanaModule },
        { RabetModule },
        { LobstrModule },
        { LedgerModule },
      ] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit/modules/freighter"),
        import("@creit.tech/stellar-wallets-kit/modules/albedo"),
        import("@creit.tech/stellar-wallets-kit/modules/xbull"),
        import("@creit.tech/stellar-wallets-kit/modules/hana"),
        import("@creit.tech/stellar-wallets-kit/modules/rabet"),
        import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
        import("@creit.tech/stellar-wallets-kit/modules/ledger"),
      ]);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const modules: any[] = [
        new FreighterModule(),
        new AlbedoModule(),
        new xBullModule(),
        new HanaModule(),
        new RabetModule(),
        new LobstrModule(),
        new LedgerModule(),
      ];

      // Generic WalletConnect wallets (incl. mobile): opt-in via env, since
      // it needs a WalletConnect Cloud projectId. Lobstr works without it.
      const wcProjectId = (import.meta.env.VITE_WC_PROJECT_ID as string | undefined)?.trim();
      if (wcProjectId) {
        const { WalletConnectModule } = await import(
          "@creit.tech/stellar-wallets-kit/modules/wallet-connect"
        );
        modules.push(
          new WalletConnectModule({
            projectId: wcProjectId,
            metadata: {
              name: "Stellar Sentinel",
              description: "Soroban observability — sign & send transactions",
              url: window.location.origin,
              icons: [],
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any)
        );
      }

      kit.StellarWalletsKit.init({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        modules: modules as any,
        network: kit.Networks.TESTNET,
      });
      return kit;
    })();
  }
  return kitPromise;
}

/** Initialize the kit (loads the wallet modules). Safe to call repeatedly. */
export async function initWalletKit(): Promise<void> {
  await loadKit();
}

/** Open the kit's wallet picker (Freighter, Albedo, xBull, Lobstr, …). */
export async function connectWallet(network: NetworkId): Promise<string> {
  const kit = await loadKit();
  kit.StellarWalletsKit.setNetwork(toKitNetwork(kit, network));
  const { address } = await kit.StellarWalletsKit.authModal();
  return address;
}

export async function connectedAddress(): Promise<string | null> {
  try {
    const kit = await loadKit();
    const { address } = await kit.StellarWalletsKit.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

export async function disconnectWallet(): Promise<void> {
  try {
    const kit = await loadKit();
    await kit.StellarWalletsKit.disconnect();
  } catch {
    /* already disconnected */
  }
}

/**
 * Subscribe to kit state (connect/disconnect/account-switch/network).
 * Fires once at startup with any restored session.
 */
export function onWalletState(
  cb: (address: string | null, networkPassphrase: string | null) => void
): () => void {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;
  void loadKit()
    .then((kit) => {
      if (cancelled) return;
      const offState = kit.StellarWalletsKit.on(
        kit.KitEventType.STATE_UPDATED,
        (e) => cb(e.payload.address ?? null, e.payload.networkPassphrase ?? null)
      );
      const offDisconnect = kit.StellarWalletsKit.on(
        kit.KitEventType.DISCONNECT,
        () => cb(null, null)
      );
      unsubscribe = () => {
        offState();
        offDisconnect();
      };
    })
    .catch(() => {
      /* kit failed to load — app remains fully usable read-only */
    });
  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

/** Sign transaction XDR with whichever wallet the user connected. */
export async function signXdr(
  xdr: string,
  network: NetworkId,
  address?: string
): Promise<string> {
  const kit = await loadKit();
  kit.StellarWalletsKit.setNetwork(toKitNetwork(kit, network));
  const res = await kit.StellarWalletsKit.signTransaction(xdr, {
    networkPassphrase: NETWORKS[network].passphrase,
    address,
  });
  return res.signedTxXdr;
}

export interface SentTx {
  hash: string;
  status: string;
  ledger: number;
}

/** Submit a signed transaction XDR and poll until it lands (or fails). */
export async function sendSignedXdr(
  network: NetworkId,
  signedXdr: string
): Promise<SentTx> {
  const cfg = NETWORKS[network];
  const tx = TransactionBuilder.fromXDR(signedXdr, cfg.passphrase);
  const sent = await getRpc(network).sendTransaction(tx);
  const hash = sent.hash;
  if (sent.status === "ERROR") {
    throw new Error(
      "Transaction rejected by the network (status ERROR on submission — check sequence/balance and try simulating again)."
    );
  }
  const final = await getRpc(network).pollTransaction(hash);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ledger = Number((final as any).ledger ?? 0);
  return { hash, status: String(final.status), ledger };
}

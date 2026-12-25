import {
  getAddress,
  getNetwork,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORKS, getRpc, type NetworkId } from "./config";

/**
 * Freighter wallet integration. Sentinel NEVER sees secret keys — the user
 * signs in the Freighter extension popup; we only exchange unsigned/signed XDR.
 * Every Freighter API call resolves to `{...} & { error? }`, so unwrap throws
 * a readable Error when the user rejects or Freighter is missing.
 */
function unwrap<T extends object>(res: T): T {
  const withError = res as T & { error?: unknown };
  if (withError.error) {
    const message =
      (withError.error as { message?: string })?.message ??
      "Freighter returned an error (request rejected?)";
    throw new Error(message);
  }
  return res;
}

export async function freighterAvailable(): Promise<boolean> {
  try {
    const res = await isConnected();
    return !res.error && res.isConnected;
  } catch {
    return false;
  }
}

export async function connectWallet(): Promise<string> {
  const res = unwrap(await requestAccess());
  return res.address;
}

export async function connectedAddress(): Promise<string | null> {
  try {
    const res = await getAddress();
    if (res.error || !res.address) return null;
    return res.address;
  } catch {
    return null;
  }
}

export async function walletNetworkPassphrase(): Promise<string | null> {
  try {
    const res = await getNetwork();
    if (res.error) return null;
    return res.networkPassphrase;
  } catch {
    return null;
  }
}

export async function signXdr(
  xdr: string,
  networkPassphrase: string,
  address?: string
): Promise<string> {
  const res = unwrap(await signTransaction(xdr, { networkPassphrase, address }));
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

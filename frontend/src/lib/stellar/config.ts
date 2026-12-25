import { Networks, rpc } from "@stellar/stellar-sdk";

export type NetworkId = "testnet" | "mainnet";

export interface NetworkConfig {
  id: NetworkId;
  label: string;
  rpcUrl: string;
  horizonUrl: string;
  passphrase: string;
  /** stellar.expert base URL for deep links */
  explorerUrl: string;
  /** Short name used by the indexer when persisting checkpoints */
  indexerNetwork: string;
}

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  testnet: {
    id: "testnet",
    label: "Testnet",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    passphrase: Networks.TESTNET,
    explorerUrl: "https://stellar.expert/explorer/testnet",
    indexerNetwork: "stellar-testnet",
  },
  mainnet: {
    id: "mainnet",
    label: "Mainnet",
    rpcUrl: "https://soroban-mainnet.stellar.org",
    horizonUrl: "https://horizon.stellar.org",
    passphrase: Networks.PUBLIC,
    explorerUrl: "https://stellar.expert/explorer/public",
    indexerNetwork: "stellar-mainnet",
  },
};

const rpcCache = new Map<NetworkId, rpc.Server>();

/** Cached Soroban RPC client per network. */
export function getRpc(network: NetworkId): rpc.Server {
  let server = rpcCache.get(network);
  if (!server) {
    server = new rpc.Server(NETWORKS[network].rpcUrl);
    rpcCache.set(network, server);
  }
  return server;
}

/** 1 XLM = 10^7 stroops */
export function stroopsToXlm(stroops: string | number | bigint): string {
  const v = BigInt(stroops.toString());
  const whole = v / 10_000_000n;
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function shortId(id: string, head = 8, tail = 6): string {
  if (id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

import { NETWORKS, type NetworkId } from "./stellar/config";

/**
 * Cross-chain read layer: public, keyless RPCs only.
 * Powers the "Cross-Chain Watchdesk" page — live head-of-chain status for
 * major networks, and one universal lookup that reports an address's native
 * + USDC balances across the corridors that connect to Stellar (Circle CCTP
 * native-USDC chains, per Circle's contract-address docs).
 */

export interface EvmChain {
  id: string;
  name: string;
  symbol: string;
  rpcUrl: string;
  /** Extra keyless endpoints, tried in order when rpcUrl fails. */
  rpcFallbacks?: string[];
  explorerUrl: string;
  /** Circle-issued native USDC ERC-20 address (Circle docs). */
  usdcAddress: string;
  rail: string;
}

export const EVM_CHAINS: EvmChain[] = [
  {
    id: "ethereum",
    name: "Ethereum",
    symbol: "ETH",
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    explorerUrl: "https://etherscan.io",
    usdcAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    rail: "CCTP home chain",
  },
  {
    id: "base",
    name: "Base",
    symbol: "ETH",
    rpcUrl: "https://mainnet.base.org",
    explorerUrl: "https://basescan.org",
    usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    rail: "CCTP native USDC",
  },
  {
    id: "arbitrum",
    name: "Arbitrum One",
    symbol: "ETH",
    rpcUrl: "https://arb1.arbitrum.io/rpc",
    explorerUrl: "https://arbiscan.io",
    usdcAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    rail: "CCTP native USDC (also USDC.e)",
  },
  {
    id: "polygon",
    name: "Polygon PoS",
    symbol: "POL",
    rpcUrl: "https://polygon-bor-rpc.publicnode.com",
    rpcFallbacks: ["https://polygon.drpc.org"],
    explorerUrl: "https://polygonscan.com",
    usdcAddress: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    rail: "CCTP native USDC",
  },
  {
    id: "optimism",
    name: "OP Mainnet",
    symbol: "ETH",
    rpcUrl: "https://mainnet.optimism.io",
    explorerUrl: "https://optimistic.etherscan.io",
    usdcAddress: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
    rail: "CCTP native USDC",
  },
];

export const SOLANA_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet.solana.com",
  "https://api.mainnet-beta.solana.com",
];
export const SOLANA_RPC = SOLANA_RPCS[0]!;
export const SOLANA_EXPLORER = "https://solscan.io";
export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const BTC_API = "https://mempool.space/api";
export const BTC_EXPLORER = "https://mempool.space";
export const STELLAR_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 12000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: "no-store", ...init, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const data = await fetchJson(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (data.error) throw new Error(data.error.message ?? `${method} failed`);
  return data.result as T;
}

function chainEndpoints(chain: EvmChain): string[] {
  return [chain.rpcUrl, ...(chain.rpcFallbacks ?? [])];
}

/** JSON-RPC against a chain, falling through its endpoints in order. */
async function rpcChain<T>(chain: EvmChain, method: string, params: unknown[]): Promise<T> {
  let lastError: unknown = null;
  for (const url of chainEndpoints(chain)) {
    try {
      return await rpc<T>(url, method, params);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error(`${chain.name} RPC unreachable`);
}

/** Solana JSON-RPC with per-endpoint fallback (public endpoints throttle by IP). */
async function solanaRpc<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: unknown = null;
  for (const url of SOLANA_RPCS) {
    try {
      return await rpc<T>(url, method, params);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("Solana RPC unreachable");
}

/** Format a BigInt amount with the given decimals, trimmed, max 6dp shown. */
export function formatUnits(value: bigint, decimals: number): string {
  const neg = value < 0n;
  const v = neg ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  let frac = (v % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  if (frac.length > 6) frac = frac.slice(0, 6).replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? "." + frac : ""}`;
}

/* ---------------- live chain status ---------------- */

export interface ChainStatus {
  id: string;
  name: string;
  symbol: string;
  kind: "stellar" | "evm" | "solana" | "bitcoin";
  height: number | null;
  heightLabel: string;
  detail: string;
  latencyMs: number | null;
  explorerUrl: string;
  ok: boolean;
}

async function evmStatus(chain: EvmChain): Promise<ChainStatus> {
  const t0 = performance.now();
  let lastError: unknown = null;
  for (const url of chainEndpoints(chain)) {
    try {
      const [blockHex, gasHex] = await Promise.all([
        rpc<string>(url, "eth_blockNumber", []),
        rpc<string>(url, "eth_gasPrice", []),
      ]);
      return {
        id: chain.id,
        name: chain.name,
        symbol: chain.symbol,
        kind: "evm",
        height: parseInt(blockHex, 16),
        heightLabel: "block",
        detail: `${formatUnits(BigInt(gasHex), 9)} gwei gas`,
        latencyMs: Math.round(performance.now() - t0),
        explorerUrl: chain.explorerUrl,
        ok: true,
      };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error(`${chain.name} RPC unreachable`);
}

async function stellarStatus(network: NetworkId): Promise<ChainStatus> {
  const t0 = performance.now();
  const data = await fetchJson(`${NETWORKS[network].horizonUrl}/ledgers?limit=1&order=desc`);
  const rec = data._embedded.records[0];
  return {
    id: "stellar",
    name: `Stellar (${network})`,
    symbol: "XLM",
    kind: "stellar",
    height: rec.sequence,
    heightLabel: "ledger",
    detail: `${rec.base_fee_in_stroops} stroops base fee · ${rec.transaction_count} txs`,
    latencyMs: Math.round(performance.now() - t0),
    explorerUrl: NETWORKS[network].explorerUrl,
    ok: true,
  };
}

async function solanaStatus(): Promise<ChainStatus> {
  const t0 = performance.now();
  const slot = await solanaRpc<number>("getSlot", []);
  return {
    id: "solana",
    name: "Solana",
    symbol: "SOL",
    kind: "solana",
    height: slot,
    heightLabel: "slot",
    detail: "mainnet-beta",
    latencyMs: Math.round(performance.now() - t0),
    explorerUrl: SOLANA_EXPLORER,
    ok: true,
  };
}

async function bitcoinStatus(): Promise<ChainStatus> {
  const t0 = performance.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  let height: number;
  try {
    const res = await fetch(`${BTC_API}/v1/blocks/tip/height`, { signal: ctl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    height = parseInt((await res.text()).trim(), 10);
  } finally {
    clearTimeout(timer);
  }
  return {
    id: "bitcoin",
    name: "Bitcoin",
    symbol: "BTC",
    kind: "bitcoin",
    height,
    heightLabel: "block",
    detail: "via mempool.space",
    latencyMs: Math.round(performance.now() - t0),
    explorerUrl: BTC_EXPLORER,
    ok: true,
  };
}

interface ChainJobMeta {
  id: string;
  name: string;
  symbol: string;
  kind: ChainStatus["kind"];
  explorerUrl: string;
  run: () => Promise<ChainStatus>;
}

function chainJobs(network: NetworkId): ChainJobMeta[] {
  return [
    {
      id: "stellar",
      name: `Stellar (${network})`,
      symbol: "XLM",
      kind: "stellar",
      explorerUrl: NETWORKS[network].explorerUrl,
      run: () => stellarStatus(network),
    },
    ...EVM_CHAINS.map(
      (c): ChainJobMeta => ({
        id: c.id,
        name: c.name,
        symbol: c.symbol,
        kind: "evm",
        explorerUrl: c.explorerUrl,
        run: () => evmStatus(c),
      })
    ),
    {
      id: "solana",
      name: "Solana",
      symbol: "SOL",
      kind: "solana",
      explorerUrl: SOLANA_EXPLORER,
      run: () => solanaStatus(),
    },
    {
      id: "bitcoin",
      name: "Bitcoin",
      symbol: "BTC",
      kind: "bitcoin",
      explorerUrl: BTC_EXPLORER,
      run: () => bitcoinStatus(),
    },
  ];
}

function failedStatus(meta: ChainJobMeta, e: unknown): ChainStatus {
  return {
    id: meta.id,
    name: meta.name,
    symbol: meta.symbol,
    kind: meta.kind,
    height: null,
    heightLabel: meta.kind === "stellar" ? "ledger" : meta.kind === "solana" ? "slot" : "block",
    detail: e instanceof Error && e.message ? e.message : "unreachable",
    latencyMs: null,
    explorerUrl: meta.explorerUrl,
    ok: false,
  };
}

/** Fetch one chain's status — the unit behind each card's Retry button. */
export async function fetchChainStatus(id: string, network: NetworkId): Promise<ChainStatus> {
  const meta = chainJobs(network).find((j) => j.id === id);
  if (!meta) throw new Error(`Unknown chain: ${id}`);
  try {
    return await meta.run();
  } catch (e) {
    return failedStatus(meta, e);
  }
}

export async function fetchAllChainStatuses(network: NetworkId): Promise<ChainStatus[]> {
  return Promise.all(chainJobs(network).map((m) => fetchChainStatus(m.id, network)));
}

/* ---------------- universal lookup ---------------- */

export type LookupKind =
  | "evm-address"
  | "evm-tx"
  | "solana-address"
  | "bitcoin-address"
  | "stellar-address"
  | "stellar-contract"
  | "unknown";

export function detectLookupKind(raw: string): LookupKind {
  const s = raw.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(s)) return "evm-tx";
  if (/^0x[0-9a-fA-F]{40}$/.test(s)) return "evm-address";
  if (/^G[A-Z2-7]{55}$/.test(s)) return "stellar-address";
  if (/^C[A-Z2-7]{55}$/.test(s)) return "stellar-contract";
  if (/^bc1[a-z0-9]{11,71}$/i.test(s)) return "bitcoin-address";
  if (/^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(s) && s.length <= 35) return "bitcoin-address";
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return "solana-address";
  return "unknown";
}

export const LOOKUP_KIND_LABEL: Record<LookupKind, string> = {
  "evm-address": "EVM address — checking native + USDC balances on 5 chains",
  "evm-tx": "EVM transaction hash — searching 5 chains",
  "solana-address": "Solana address",
  "bitcoin-address": "Bitcoin address",
  "stellar-address": "Stellar account (G…)",
  "stellar-contract": "Stellar contract (C…)",
  unknown: "Paste a 0x address/hash, G…/C… Stellar id, Solana pubkey, or BTC address",
};

export interface EvmBalanceRow {
  chain: EvmChain;
  native: string | null;
  usdc: string | null;
}

export async function lookupEvmAddress(address: string): Promise<EvmBalanceRow[]> {
  const padded = address.slice(2).toLowerCase().padStart(64, "0");
  return Promise.all(
    EVM_CHAINS.map(async (chain) => {
      const [native, usdc] = await Promise.all([
        rpcChain<string>(chain, "eth_getBalance", [address, "latest"]).catch(() => null),
        rpcChain<string>(chain, "eth_call", [
          { to: chain.usdcAddress, data: `0x70a08231${padded}` },
          "latest",
        ]).catch(() => null),
      ]);
      return {
        chain,
        native: native ? formatUnits(BigInt(native), 18) : null,
        usdc: usdc ? formatUnits(BigInt(usdc), 6) : null,
      };
    })
  );
}

export interface EvmTxHit {
  chain: EvmChain;
  status: string;
  from: string;
  to: string | null;
  valueNative: string;
  block: number | null;
  gasUsed: string | null;
}

export async function lookupEvmTx(hash: string): Promise<EvmTxHit[]> {
  const settled = await Promise.allSettled(
    EVM_CHAINS.map(async (chain) => {
      const tx: any = await rpcChain(chain, "eth_getTransactionByHash", [hash]);
      if (!tx) return null;
      const receipt: any = await rpcChain(chain, "eth_getTransactionReceipt", [hash]).catch(() => null);
      const status = !receipt ? "pending" : receipt.status === "0x1" ? "success" : "failed";
      return {
        chain,
        status,
        from: tx.from ?? "—",
        to: tx.to ?? "contract creation",
        valueNative: formatUnits(BigInt(tx.value ?? "0x0"), 18),
        block: tx.blockNumber ? parseInt(tx.blockNumber, 16) : null,
        gasUsed: receipt?.gasUsed ? formatUnits(BigInt(receipt.gasUsed), 0) : null,
      } satisfies EvmTxHit;
    })
  );
  return settled.flatMap((s) => (s.status === "fulfilled" && s.value ? [s.value] : []));
}

export async function lookupSolanaBalance(address: string): Promise<string> {
  const res: any = await solanaRpc("getBalance", [address]);
  return formatUnits(BigInt(Math.trunc(res.value)), 9);
}

export async function lookupBitcoinBalance(address: string): Promise<string> {
  const data: any = await fetchJson(`${BTC_API}/address/${encodeURIComponent(address)}`);
  const cs = data.chain_stats;
  if (!cs) throw new Error("Bitcoin address not found or malformed");
  const sat = BigInt(cs.funded_txo_sum) - BigInt(cs.spent_txo_sum);
  return formatUnits(sat, 8);
}

export async function lookupStellarAccount(
  horizonUrl: string,
  address: string
): Promise<{ xlm: string | null; usdc: string | null; subentries: number }> {
  const data: any = await fetchJson(`${horizonUrl}/accounts/${address}`);
  const balances: any[] = data.balances ?? [];
  const xlm = balances.find((b) => b.asset_type === "native")?.balance ?? null;
  const usdc =
    balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR_USDC_ISSUER)?.balance ??
    null;
  return { xlm, usdc, subentries: data.subentry_count ?? 0 };
}

/**
 * Sentinel Bot knowledge base: offline Q&A about Stellar Sentinel itself.
 * Keyword-scored matching in the browser — no network, no account, no LLM.
 * Answers describe the app as built; anything off-topic gets an honest
 * "here's what I can answer" fallback instead of a made-up reply.
 */

export interface KnowledgeEntry {
  keywords: string[];
  answer: string;
}

const ENTRIES: KnowledgeEntry[] = [
  {
    keywords: [
      "what is stellar sentinel", "what is sentinel", "stand out", "different", "unique",
      "special", "purpose", "about sentinel", "who made", "who built", "uche102",
      "what does sentinel do", "why sentinel",
    ],
    answer:
      "What makes Sentinel stand out? It combines four jobs in one keyless dashboard: (1) live Soroban event decoding with watchlist alerts, (2) simulate → sign → send with any Stellar wallet, (3) cross-chain USDC corridor monitoring plus a CCTP planner, and (4) agent-payment indexing with x402 tools. On top of that, Price Guard guards the XLM/USD price with a multi-oracle median. It was built by uche102 and is open source on GitHub (uche102/stellar-sentinel). No secret keys, and the frontend needs no backend or database.",
  },
  {
    keywords: [
      "secret key", "private key", "seed phrase", "seed", "my key", "keys safe", "is it safe",
      "safe to connect", "steal", "hack my wallet",
    ],
    answer:
      "Your secret key never touches Sentinel. Signing happens inside your own wallet (Freighter, Albedo, xBull, Hana, Rabet, Lobstr, Ledger…) via Stellar Wallets Kit — Sentinel only passes unsigned transaction XDR back and forth for you to approve. Everything else here is read-only public data, and the bot panel itself is just local text.",
  },
  {
    keywords: [
      "which wallets", "connect wallet", "connect my wallet", "freighter", "albedo", "xbull",
      "hana", "rabet", "lobstr", "ledger", "walletconnect", "supported wallet", "wallet button",
    ],
    answer:
      "Use the wallet button in the header: Freighter, Albedo, xBull, Hana, Rabet, Lobstr and Ledger are supported via Stellar Wallets Kit. WalletConnect works too if a project ID is configured. Pick Testnet or Mainnet in the header first so the wallet connects on the network you're viewing.",
  },
  {
    keywords: [
      "price guard", "oracle", "median", "kraken", "coinbase", "coingecko", "binance",
      "diverged", "stale", "xlm price", "price of xlm", "usd price",
    ],
    answer:
      "Price Guard (on Network Pulse) fetches XLM/USD from CoinGecko, Binance, Kraken and Coinbase and takes the median. If any source deviates more than 2% from the median it flags DIVERGED; if the newest quote is over 2 minutes old, STALE; it needs at least 2 live sources. Kraken's REST API often fails from browsers because it doesn't reliably send CORS headers, so Coinbase was added as a fourth source — when Kraken shows 'failed' the other three still carry the guard, and failures are always shown, never hidden.",
  },
  {
    keywords: [
      "polygon", "solana", "retry", "unreachable", "not reachable", "rpc", "endpoint",
      "why did", "401", "403", "429", "cross chain", "cross-chain", "watchdesk", "chain status",
    ],
    answer:
      "The Cross-Chain page reads live heads from keyless public RPCs. If a provider is down, the card shows the real error and a Retry button, and Sentinel automatically falls through to a second endpoint (Polygon: PublicNode Bor, then dRPC; Solana: PublicNode, then Solana's official endpoints). Polygon's old endpoint was retired by Polygon and now answers 401 to everyone — that's why it failed before; the new endpoints fixed it. Retry works even while auto-refresh is paused.",
  },
  {
    keywords: [
      "cctp", "planner", "deposit", "bridge", "corridor", "burn", "mint", "attestation", "iris",
      "usdc from", "move usdc",
    ],
    answer:
      "The CCTP corridor planner (Cross-Chain page) spells out a Circle CCTP route: pick a source chain, amount and your Stellar G… destination, and it shows burn → Iris attestation → mint USDC:G… with copyable addresses. It is a read-only planner — Sentinel never bridges, swaps or holds funds; execution happens in your wallet or Circle App Kit.",
  },
  {
    keywords: [
      "simulator", "simulate", "simulation", "fee estimate", "estimate fee", "prepare transaction",
      "sign and send", "send a payment", "dry run",
    ],
    answer:
      "The Simulator builds a payment (XLM or a custom asset), then runs Soroban RPC simulation to estimate the real fee, CPU/memory footprint and auth requirements, and shows the prepared XDR. Connect a wallet there and it can sign & send for real — you always confirm in your wallet, and no keys ever reach Sentinel.",
  },
  {
    keywords: [
      "explorer", "friendbot", "trustline", "look up account", "contract details", "transaction hash",
      "what is this account", "fungus", "fund account",
    ],
    answer:
      "The Explorer looks up three things: G… accounts (balances, trustlines, signers, thresholds), C… contracts (instance plus recent decoded events), and 64-character transaction hashes (status, fee charged, operations). On testnet, the Explorer can also fund a fresh account with Friendbot and add a USDC trustline to your connected wallet.",
  },
  {
    keywords: [
      "events", "alerts", "alert", "watchlist", "bell", "notifications", "decoded events",
      "event sentinel", "subscribe", "watch contract",
    ],
    answer:
      "Event Sentinel polls Soroban RPC getEvents every few seconds and decodes ScVal topics/values into plain transfer / approve / mint / burn summaries. Bell any contract in the feed (or paste its C… address) to watch it: matches raise in-page alerts and browser notifications, optionally only above a minimum amount. The watchlist is stored only in your browser.",
  },
  {
    keywords: [
      "agent payments", "agent", "x402", "mpp", "micropayment", "micropayments", "probe",
      "requirement builder", "budget planner", "machine payment", "402", "pay per call",
    ],
    answer:
      "The Agent Payments page indexes recent Stellar payments and flags small ones (at or under your threshold) as agent candidates — the size pattern of x402/MPP machine billing. You can watch agent accounts, plan a 30-day budget (price per call × calls per day vs a cap), build a draft x402 HTTP 402 requirement for USDC/EURC/XLM, and probe a paid API URL without paying to see its 402 price. It is a heuristic, read-only dashboard — nothing here charges anyone.",
  },
  {
    keywords: ["testnet", "mainnet", "network toggle", "switch network", "sandbox", "real network"],
    answer:
      "Use the Testnet/Mainnet toggle in the header. Testnet is the sandbox: free XLM from Friendbot and sample contracts, safe for experiments. Mainnet is the live network with real assets. Switching it changes which RPC/Horizon Sentinel reads, and your wallet should connect on the same network.",
  },
  {
    keywords: [
      "backend", "indexer", "database", "supabase", "postgres", "render", "server",
      "open source", "github", "code", "self host", "host it myself",
    ],
    answer:
      "The repo ships an optional TypeScript indexer (src/) that polls RPC getEvents, decodes and normalizes events, and checkpoints to Postgres when DATABASE_URL is set; with no database it runs in-memory with zero config. The frontend never needs it — it talks directly to public RPC/Horizon. Deployment notes and render.yaml are in the repo root, and the source is on GitHub as uche102/stellar-sentinel.",
  },
  {
    keywords: [
      "who are you", "your name", "bot", "voice", "speak", "talk", "hover", "explain", "yourself",
    ],
    answer:
      "I'm the Sentinel Bot! Hover anything on the page and my bubble quietly explains what it does — no sound. Click me and I'll say a page tip in my recorded voice. Ask me questions right here in this panel: try 'Is my secret key safe?', 'How does Price Guard work?' or 'Why did Polygon fail?' I answer from Sentinel's knowledge first; if I don't know, I check live online sources (the GitHub repo README, Wikipedia, DuckDuckGo, and the live Price Guard oracles) and show the source. Press Listen and I'll read the last answer aloud.",
  },
  {
    keywords: ["hackathon", "dorahacks", "prize", "submit", "submission", "judging", "full orbit"],
    answer:
      "Stellar Sentinel was built as an open-source submission for Stellar Hacks: Full Orbit on DoraHacks, mapping to ideas from that list — an oracle price guard, CCTP deposit corridor planning, and an agent payments dashboard. Everything in the app is live and clickable (no mock-ups). The live demo link is in the GitHub README; check the DoraHacks page for the current deadline and prize details.",
  },
  {
    keywords: ["fee", "fees", "cost", "expensive", "cheap", "gas"],
    answer:
      "Stellar fees are tiny — a base fee of 100 stroops (0.00001 XLM) per operation, which Network Pulse shows live. Soroban contract calls cost more because of CPU/memory resources, which is exactly what the Simulator estimates before you sign. On the Cross-Chain page, compare Ethereum-layer gas in gwei against a Stellar ledger close — that fee gap is the product story.",
  },
];

export const FALLBACK_ANSWER =
  "I checked my built-in Sentinel knowledge and looked online, but I still couldn't find a confident answer to that. I can explain Sentinel itself — what it is, wallets and key safety, Price Guard, Cross-Chain retries, the CCTP planner, the Simulator, Explorer/Friendbot/trustlines, Event Sentinel alerts, Agent Payments and x402, testnet vs mainnet, fees and the backend — and for general Stellar/crypto topics I can pull live answers from the GitHub README, Wikipedia and DuckDuckGo with sources shown. Try rephrasing, or tap a suggestion chip.";

export const SUGGESTED_QUESTIONS: string[] = [
  "What is Stellar Sentinel?",
  "Is my secret key safe?",
  "How does Price Guard work?",
  "Why did Polygon fail?",
  "Which wallets can I connect?",
  "What is the x402 builder?",
];

export function findKnowledgeAnswer(raw: string): string | null {
  const q = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!q) return null;
  if (/^(hi|hello|hey)\b/.test(q)) {
    return "Hello! Ask me anything about Stellar Sentinel — wallets, Price Guard, Cross-Chain retries, the CCTP planner, Agent Payments, or just hover around and I'll explain what things do.";
  }
  if (/\b(thanks|thank you)\b/.test(q)) {
    return "Anytime! Hover anything to learn what it does, or ask me another question about Sentinel.";
  }
  if (/^(bye|goodbye)\b/.test(q)) {
    return "See you around — I'll be right here in the corner keeping watch.";
  }
  let best: KnowledgeEntry | null = null;
  let bestScore = 0;
  for (const entry of ENTRIES) {
    let score = 0;
    for (const k of entry.keywords) {
      if (q.includes(k)) score += k.includes(" ") ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  return best ? best.answer : null;
}


export function answerQuestion(raw: string): string {
  return findKnowledgeAnswer(raw) ?? FALLBACK_ANSWER;
}

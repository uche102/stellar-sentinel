# stellar-sentinel

<p align="center"><img src="frontend/public/logo.svg" width="96" alt="Stellar Sentinel logo" /></p>

**Live demo:** https://stellar-sentinel.vercel.app/

Open-source observability and security monitoring platform for Stellar Soroban smart contracts.

Stellar Sentinel has two parts:

- **`frontend/`** — a Vite + React dashboard (deployed on Vercel) that talks **directly** to
  Stellar's public Soroban RPC and Horizon APIs. No backend or database required.
- **`src/`** — a TypeScript indexer that polls Soroban RPC `getEvents`, decodes/normalizes
  contract events and checkpoints progress in Postgres when `DATABASE_URL` is set
  (see `sql/schema.sql`); with no database it runs in-memory — zero configuration needed.

## Frontend features

### 1. Network Pulse (live network overview)
Latest ledger, average close time, ≈tx/s, success rate, protocol version and base fee from
Horizon, plus a transactions-per-ledger bar chart and RPC health. Auto-refreshes every 8s.
Testnet/mainnet toggle in the header. Includes a **Price Guard**: XLM/USD as the median of
CoinGecko/Binance/Kraken/Coinbase, flagged DIVERGED if any source deviates >2% from the median or
STALE after 2 minutes — the oracle-guard pattern lending apps rely on before trusting a price.

### 2. Account & Contract Explorer
Look up any of:
- **G… account** — balances/trustlines, sequence, signers, thresholds, auth flags (Horizon)
- **C… contract** — SAC balance, contract instance, and its most recent decoded events (RPC)
- **64-char tx hash** — status, fee charged, operations, source account (RPC, envelope parsed)

IDs are validated client-side with `StrKey` checksums before any request is made.

### 3. Live Soroban Event Sentinel
Polls RPC `getEvents` every 6s, decodes ScVal topics/values in the browser and classifies
SEP-41 style events (`transfer`, `approve`, `mint`, `burn`, `clawback`, …) — the same
normalizer logic as the backend indexer. Filter by kind, contract, tx hash or event name;
pause/resume the stream; expand any event to see raw decoded topics/value.

### Bonus: Transaction Simulator (simulate → sign → send)
Builds an unsigned payment (XLM or a custom asset), then runs Soroban RPC
`simulateTransaction` + `prepareTransaction` to estimate the real fee (incl. resource
pricing), CPU/memory footprint and auth requirements — and shows the prepared XDR.
Connect **any Stellar wallet** (Freighter, Albedo, xBull, Lobstr, Hana, Rabet, Ledger…
via Stellar Wallets Kit) and Sentinel can then *sign & send* that transaction for real
(Sentinel only exchanges XDR — signing happens in the user's wallet).
The Explorer can also fund a fresh testnet account via Friendbot and add a trustline
to your own wallet account.

**No secret keys are ever collected or transmitted.**

### Alerts (Event Sentinel watchlist)
Bell any contract in the live feed (or paste its `C…` address) to watch it: matching
events raise an in-page alert and a browser notification, optionally only above a
min-amount threshold. Watchlist persists in your browser's localStorage.

### 4. Cross-Chain Watchdesk (Stellar ↔ EVM · BTC · SOL)
Stellar's 2026 story is connectivity (Axelar, Circle CCTP, LayerZero). The Watchdesk extends
Sentinel's read-only monitoring to the corridors assets actually travel through, using only
keyless public RPCs:
- **Live chain status** — head block/slot + RPC latency (and live gas price on EVM chains)
  for Stellar, Ethereum, Base, Arbitrum, Polygon, OP Mainnet, Solana and Bitcoin, refreshed
  every 20s, each card failed-soft if a public node drops. Failed cards get a
  working **Retry** button (plus **Retry failed** for all down chains) that refetches just
  that chain — even while auto-refresh is paused — and shows the real error.
- **One universal lookup** — paste a `0x` address, EVM tx hash, `G…` Stellar account, Solana
  pubkey or BTC address and get detected balances in one view: native + **USDC** balances read
  via `eth_call balanceOf` from each chain's Circle-issued native USDC contract, SOL and BTC
  balances, Stellar XLM/USDC trustline balance, or a tx's status/from/to/value/gas across the
  tracked EVM chains.
- **CCTP deposit corridor planner** — pick a source chain, amount and Stellar destination,
  and get the burn→attest→mint route with copyable contract/asset addresses (read-only planner;
  execution in your wallet / Circle App Kit).
- **USDC corridors table** — the canonical Circle-issued USDC contract/mint per network
  (Ethereum, Base, Arbitrum, Polygon, OP, Solana, Stellar) with copy buttons, linking the
  CCTP burn/mint rails Sentinel users actually move dollars along.

Read-only throughout: Sentinel never bridges, swaps, signs for other chains, or holds keys.
(EVM/BTC/SOL panels read mainnet; the Stellar row follows the Testnet/Mainnet toggle.)

### 5. Agent Payments (x402 / MPP machine payments)
Machine-to-machine billing on Stellar, read-only throughout:
- **Live payment feed** — the latest classic payments from Horizon, with small payments
  (at/under a threshold you set) flagged as *agent candidates* — the size pattern of
  x402/MPP-style API billing. Filter by asset (XLM/USDC/EURC/other) or candidates only.
- **Agent watchlist** — pin agent/service accounts (localStorage only); their payments
  highlight in the feed with a WATCHED badge.
- **Budget planner** — price-per-call × calls/day against a 30-day cap, with an
  affordable-calls estimate and WITHIN/OVER BUDGET verdict.
- **x402 requirement builder** — resource URL, price, currency (USDC/EURC/XLM), asset
  contract and pay-to account in, a draft HTTP 402 (`x402Version: 1`, exact scheme on
  Stellar) JSON body out.
- **Endpoint probe** — request a paid API URL *without paying* and see whether it answers
  402 with x402 schemes (browser/CORS failures are reported honestly).

## Run the frontend locally

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build` (output in `frontend/dist`).
Deploying to Vercel: set the project **Root Directory** to `frontend`, framework preset
**Vite** — no environment variables needed, the app only calls public Stellar endpoints.

## Run the indexer backend

```bash
cp .env.example .env   # set DATABASE_URL (Postgres)
npm install
npm run dev            # tsx src/index.ts — polls forever by default
# single pass instead: INDEXER_ONCE=true npm run dev
# or: npm run build && npm start
```

Apply `sql/schema.sql` to your Postgres first (creates `events` + `indexer_state`,
matching `src/database/`). The indexer checkpoints the last processed ledger per network,
so restarts resume where they stopped. **No database?** Leave `DATABASE_URL` unset and
the indexer runs in-memory (events to stdout/logs, RAM checkpoint) — fine for demos;
set it for persistent storage.

### Deploy the backend on Render

The repo ships a [`render.yaml`](render.yaml) Blueprint (Background Worker).

1. In Render: **New + → Blueprint**, connect `uche102/stellar-sentinel`
   (branch `arena/f1ba2250-stellar-sentinel`, or `main` after merging).
   The Blueprint pre-fills build/start commands — no manual config needed.
2. When prompted, paste **`DATABASE_URL`** (secret — never commit it):
   Supabase → Project Settings → Database → **Connection string** (Session pooler,
   port 6543 recommended for long-lived connections), or any other Postgres.
3. Deploy. Logs should show `PostgreSQL connected`, then `Processing ledgers …`
   every `INDEXER_INTERVAL_MS`. `GET /health` on `$PORT` reports checkpoint/last-run
   status (useful if you run it as a Web Service instead of a Worker).

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | no | — | Postgres connection string (tables from `sql/schema.sql`). Unset = in-memory mode |
| `STELLAR_RPC_URL` | no | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint |
| `STELLAR_NETWORK` | no | `stellar-testnet` | Checkpoint key in `indexer_state` |
| `INDEXER_INTERVAL_MS` | no | `15000` | Poll interval for the indexing loop |
| `INDEXER_ONCE` | no | `false` | `true` = single pass then exit (local checks) |
| `PORT` | no | `10000` | Health-server port; Render injects it for web services |
| `NODE_ENV` | no | — | Set `production` on Render |

> Worker vs Web Service: a **Background Worker** runs the loop continuously (recommended).
> A free-tier **Web Service** also works — it binds `$PORT` and serves `/health` — but Render
> sleeps free web services when idle, pausing indexing until the next request/deploy.

## Architecture

```
frontend/src/
  lib/stellar/config.ts    networks (testnet/mainnet), RPC client cache, stroop helpers
  lib/stellar/api.ts       Horizon + Soroban RPC calls (ledgers, accounts, events, txs)
  lib/stellar/oracle.ts    multi-oracle XLM/USD median price guard
  lib/stellar/decode.ts    ScVal decoding + SEP-41 event classification
  lib/stellar/simulate.ts  unsigned tx building + simulate/prepare
  lib/crosschain.ts        public-RPC status + universal multi-chain/USDC lookup
  pages/Overview.tsx       Network Pulse
  pages/Explorer.tsx       Account & Contract Explorer
  pages/Events.tsx         Live Soroban Event Sentinel
  pages/Simulator.tsx      Transaction Simulator
  pages/CrossChain.tsx     Cross-Chain Watchdesk (status grid, lookup, USDC corridors)

src/                       backend indexer (ESM, NodeNext)
  stellar/rpc.ts           Soroban RPC client
  stellar/events.ts        paginated getEvents
  stellar/decoder.ts       ScVal -> JS, contract ID normalization
  stellar/normalizer.ts    transfer / approve / fee classification
  database/                Postgres persistence + ledger checkpoints
```

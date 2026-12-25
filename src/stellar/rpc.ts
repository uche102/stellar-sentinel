import { Server } from "@stellar/stellar-sdk/rpc";

const RPC_URL =
  process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";

export const stellarRpc = new Server(RPC_URL);

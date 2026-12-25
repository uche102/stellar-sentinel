import {
  Asset,
  BASE_FEE,
  Operation,
  TransactionBuilder,
  rpc,
  StrKey,
  type Account,
} from "@stellar/stellar-sdk";
import { NETWORKS, getRpc, stroopsToXlm, type NetworkId } from "./config";

export interface SimulatePaymentInput {
  network: NetworkId;
  source: string;
  destination: string;
  amount: string;
  /** "native" for XLM, or a classic asset code */
  assetCode: string;
  assetIssuer: string;
}

export interface SimulationResult {
  ok: boolean;
  error?: string | undefined;
  /** Estimated total fee in stroops (string) */
  feeStroops: string;
  feeXlm: string;
  /** Soroban resource fee in stroops, when the RPC reports one */
  resourceFeeStroops?: string | undefined;
  cpuInstructions?: number | undefined;
  memoryBytes?: number | undefined;
  authEntries: number;
  /** Prepared (simulation-adjusted) transaction XDR */
  preparedXdr: string;
  /** Raw unsigned XDR as built, before simulation */
  builtXdr: string;
  sourceSequence: string;
}

export function validateAccountId(id: string): string | null {
  const v = id.trim();
  if (!StrKey.isValidEd25519PublicKey(v)) return "Enter a valid Stellar account ID (starts with G, 56 characters).";
  return null;
}

/**
 * Build an unsigned payment transaction and run it through Soroban RPC
 * simulation (rpc.simulateTransaction + rpc.prepareTransaction).
 * No secret keys are involved — this is fee/resource estimation only.
 */
export async function simulatePayment(input: SimulatePaymentInput): Promise<SimulationResult> {
  const cfg = NETWORKS[input.network];
  const rpcServer = getRpc(input.network);

  let sourceAccount: Account;
  try {
    sourceAccount = await rpcServer.getAccount(input.source.trim());
  } catch {
    throw new Error(
      `Source account ${input.source.slice(0, 8)}… was not found on ${cfg.label}. Fund it first (e.g. Friendbot on testnet) or check the address.`
    );
  }

  const asset =
    input.assetCode.trim().toUpperCase() === "XLM" || !input.assetCode.trim()
      ? Asset.native()
      : new Asset(input.assetCode.trim(), input.assetIssuer.trim());

  const issuer = asset.getIssuer() ?? "";
  if (asset.getCode() !== "XLM" && !StrKey.isValidEd25519PublicKey(issuer)) {
    throw new Error("Enter a valid issuer account (G…) for the custom asset.");
  }

  const tx = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: cfg.passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: input.destination.trim(),
        asset,
        amount: input.amount.trim(),
      })
    )
    .setTimeout(300)
    .build();

  const builtXdr = tx.toXDR();

  const simulation = await rpcServer.simulateTransaction(tx);

  // rpc.Api.SimulateTransactionErrorResponse carries an `error` string.
  const simError = (simulation as rpc.Api.SimulateTransactionErrorResponse).error;
  if (simError) {
    return {
      ok: false,
      error: simError,
      feeStroops: BASE_FEE,
      feeXlm: stroopsToXlm(BASE_FEE),
      authEntries: 0,
      preparedXdr: "",
      builtXdr,
      sourceSequence: sourceAccount.sequenceNumber(),
    };
  }

  const sim = simulation as rpc.Api.SimulateTransactionSuccessResponse;
  const authEntries = sim.result?.auth?.length ?? 0;
  const resourceFee = sim.minResourceFee;

  // Resources (CPU/memory) live on the Soroban transaction data.
  let cpuInstructions: number | undefined;
  let memoryBytes: number | undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = (sim as any).transactionData;
    const resources = typeof data?.resources === "function" ? data.resources() : data?.resources;
    if (resources) {
      cpuInstructions = Number(resources.instructions?.() ?? resources.instructions);
      memoryBytes = Number(resources.memoryBytes?.() ?? resources.memoryBytes);
      if (!Number.isFinite(cpuInstructions)) cpuInstructions = undefined;
      if (!Number.isFinite(memoryBytes)) memoryBytes = undefined;
    }
  } catch {
    /* classic payment txs may not carry Soroban data — that's fine */
  }

  let preparedXdr = builtXdr;
  let feeStroops = BASE_FEE;
  try {
    const prepared = await rpcServer.prepareTransaction(tx);
    preparedXdr = prepared.toXDR();
    feeStroops = prepared.fee;
  } catch {
    /* fall back to base fee + resource fee estimate */
    if (resourceFee) feeStroops = String(Number(BASE_FEE) + Number(resourceFee));
  }

  return {
    ok: true,
    feeStroops,
    feeXlm: stroopsToXlm(feeStroops),
    resourceFeeStroops: resourceFee ? String(resourceFee) : undefined,
    cpuInstructions,
    memoryBytes,
    authEntries,
    preparedXdr,
    builtXdr,
    sourceSequence: sourceAccount.sequenceNumber(),
  };
}

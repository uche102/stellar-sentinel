import { stellarRpc } from "./rpc.js";

export async function getLatestLedger(): Promise<number> {
  const result = await stellarRpc.getLatestLedger();

  return result.sequence;
}

import * as dotenv from "dotenv";
import { VersionedTransaction } from "@solana/web3.js";
import { encodeAction, ActionType } from "./utils/action-encoder";
import { uploadToIPFS } from "./utils/ipfs";

dotenv.config();

export interface ActionCreationResult {
  ipfsHash: string;
  ipfsUrl: string;
  encodedCalldata: Buffer;
  actionType: number;
  target: string;
  value: string;
}

export async function createArbitrumAction(
  solanaCalldata: Buffer | string,
  target: string = "0x0000000000000000000000000000000000000000",
  value: bigint | string | number = 0,
  actionType: number = ActionType.EXECUTE
): Promise<ActionCreationResult> {
  const calldataBuffer = typeof solanaCalldata === "string" 
    ? Buffer.from(solanaCalldata, "base64")
    : solanaCalldata;

  console.log(`📦 Encoding Solana calldata in Action Standard Format...`);
  console.log(`   Calldata size: ${calldataBuffer.length} bytes`);
  console.log(`   Target: ${target}`);
  console.log(`   Value: ${value}`);
  console.log(`   Action Type: ${actionType}`);

  const encodedCalldata = encodeAction(
    actionType,
    target,
    value,
    calldataBuffer
  );

  console.log(`   Encoded size: ${encodedCalldata.length} bytes`);

  console.log(`📤 Uploading to IPFS...`);
  const ipfsHash = await uploadToIPFS(encodedCalldata);
  const ipfsUrl = `https://ipfs.io/ipfs/${ipfsHash}`;

  console.log(`✅ IPFS upload complete:`);
  console.log(`   Hash: ${ipfsHash}`);
  console.log(`   URL: ${ipfsUrl}`);

  return {
    ipfsHash,
    ipfsUrl,
    encodedCalldata,
    actionType,
    target,
    value: typeof value === "bigint" ? value.toString() : String(value),
  };
}

export async function createActionFromJupiterSwap(
  jupiterSwapTransaction: string
): Promise<ActionCreationResult> {
  const calldataBuffer = Buffer.from(jupiterSwapTransaction, "base64");
  
  return createArbitrumAction(
    calldataBuffer,
    "0x0000000000000000000000000000000000000000",
    0,
    ActionType.EXECUTE
  );
}

export async function createActionFromJupiterLend(
  solanaTransaction: VersionedTransaction
): Promise<ActionCreationResult> {
  const calldataBuffer = Buffer.from(solanaTransaction.serialize());
  
  return createArbitrumAction(
    calldataBuffer,
    "0x0000000000000000000000000000000000000000",
    0,
    ActionType.EXECUTE
  );
}

async function main() {
  const testCalldata = Buffer.from("test calldata for Solana transaction");
  const result = await createArbitrumAction(testCalldata);
  
  console.log("\n✅ Action created:");
  console.log(`   IPFS Hash: ${result.ipfsHash}`);
  console.log(`   IPFS URL: ${result.ipfsUrl}`);
}

if (require.main === module) {
  main().catch(console.error);
}


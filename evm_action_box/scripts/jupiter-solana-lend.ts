import * as dotenv from "dotenv";
import { Connection, Keypair, PublicKey, TransactionMessage, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { BN } from "bn.js";
import { SOLANA_MAINNET_RPC } from "../config/constants";

dotenv.config();

let lendModule: any = null;

async function getLendModule() {
  if (!lendModule) {
    lendModule = require("@jup-ag/lend/earn");
  }
  return lendModule;
}

export interface JupiterLendDepositResult {
  transaction: VersionedTransaction;
  instruction: TransactionInstruction;
  asset: PublicKey;
  amount: InstanceType<typeof BN>;
}

export interface JupiterLendWithdrawResult {
  transaction: VersionedTransaction;
  instruction: TransactionInstruction;
  asset: PublicKey;
  amount: InstanceType<typeof BN>;
}

export const JUPITER_LEND_TOKENS = {
  USDC: {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
  },
  USDT: {
    address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
  },
};

export async function getJupiterLendDepositTransaction(
  asset: PublicKey,
  amount: InstanceType<typeof BN>,
  signer: PublicKey,
  connection: Connection
): Promise<JupiterLendDepositResult> {
  console.log(`   📝 Getting Jupiter Lend deposit instruction...`);
  console.log(`      Asset: ${asset.toString()}`);
  console.log(`      Amount: ${amount.toString()} (${amount.toNumber() / 10**6} tokens)`);
  console.log(`      Signer: ${signer.toString()}`);

  const { getDepositIx } = await getLendModule();
  const depositIx = await getDepositIx({
    amount,
    asset,
    signer,
    connection,
    cluster: "mainnet",
  });

  const instruction = new TransactionInstruction({
    programId: new PublicKey(depositIx.programId),
    keys: depositIx.keys.map((key: any) => ({
      pubkey: new PublicKey(key.pubkey),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    data: Buffer.from(depositIx.data),
  });

  const latestBlockhash = await connection.getLatestBlockhash();
  const messageV0 = new TransactionMessage({
    payerKey: signer,
    recentBlockhash: latestBlockhash.blockhash,
    instructions: [instruction],
  }).compileToV0Message();

  const transaction = new VersionedTransaction(messageV0);

  return {
    transaction,
    instruction,
    asset,
    amount,
  };
}

export async function getJupiterLendWithdrawTransaction(
  asset: PublicKey,
  amount: InstanceType<typeof BN>,
  signer: PublicKey,
  connection: Connection
): Promise<JupiterLendWithdrawResult> {
  console.log(`   📝 Getting Jupiter Lend withdraw instruction...`);
  console.log(`      Asset: ${asset.toString()}`);
  console.log(`      Amount: ${amount.toString()} (${amount.toNumber() / 10**6} tokens)`);
  console.log(`      Signer: ${signer.toString()}`);

  const { getWithdrawIx } = await getLendModule();
  const withdrawIx = await getWithdrawIx({
    amount,
    asset,
    signer,
    connection,
    cluster: "mainnet",
  });

  const instruction = new TransactionInstruction({
    programId: new PublicKey(withdrawIx.programId),
    keys: withdrawIx.keys.map((key: any) => ({
      pubkey: new PublicKey(key.pubkey),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    data: Buffer.from(withdrawIx.data),
  });

  const latestBlockhash = await connection.getLatestBlockhash();
  const messageV0 = new TransactionMessage({
    payerKey: signer,
    recentBlockhash: latestBlockhash.blockhash,
    instructions: [instruction],
  }).compileToV0Message();

  const transaction = new VersionedTransaction(messageV0);

  return {
    transaction,
    instruction,
    asset,
    amount,
  };
}

export async function getLendingTokenInfo(asset: PublicKey, connection: Connection) {
  const { getLendingTokens, getLendingTokenDetails } = await getLendModule();
  const allTokens = await getLendingTokens({ connection });
  const tokenDetails = await getLendingTokenDetails({
    lendingToken: allTokens.find((token: PublicKey) => {
      return token.toString();
    }) || allTokens[0],
    connection,
  });
  return tokenDetails;
}

export async function getUserLendingInfo(asset: PublicKey, user: PublicKey, connection: Connection) {
  const { getUserLendingPositionByAsset } = await getLendModule();
  return await getUserLendingPositionByAsset({
    asset,
    user,
    connection,
  });
}

async function main() {
  const connection = new Connection(SOLANA_MAINNET_RPC);
  const privateKey = process.env.SOLANA_PRIVATE_KEY || "";
  
  if (!privateKey) {
    throw new Error("SOLANA_PRIVATE_KEY not set");
  }

  const signer = Keypair.fromSecretKey(
    Buffer.from(JSON.parse(privateKey))
  );

  const usdc = new PublicKey(JUPITER_LEND_TOKENS.USDC.address);
  const amount = new BN(1000000);

  console.log("Testing Jupiter Lend Deposit...");
  const depositResult = await getJupiterLendDepositTransaction(
    usdc,
    amount,
    signer.publicKey,
    connection
  );

  console.log("\n✅ Deposit transaction created:");
  console.log(`   Transaction size: ${depositResult.transaction.serialize().length} bytes`);
  console.log(`   Instruction program: ${depositResult.instruction.programId.toString()}`);
}

if (require.main === module) {
  main().catch(console.error);
}

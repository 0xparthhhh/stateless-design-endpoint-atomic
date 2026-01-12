import * as dotenv from "dotenv";
import { ethers } from "ethers";
import { Connection, PublicKey } from "@solana/web3.js";
import { BN } from "bn.js";
import * as fs from "fs";
import * as path from "path";
import { getJupiterLendDepositTransaction, JUPITER_LEND_TOKENS } from "./jupiter-solana-lend";
import { createActionFromJupiterLend } from "./create-arbitrum-action";
import { ARBITRUM_MAINNET_RPC, SOLANA_MAINNET_RPC } from "../config/constants";

dotenv.config();

interface UserActionResult {
  actionId: number;
  arbitrumTxHash: string;
  ipfsHash: string;
  ipfsUrl: string;
  jupiterLend: {
    asset: string;
    amount: string;
    action: "deposit" | "withdraw";
  };
}

export async function createSolanaActionFromArbitrum(
  arbitrumWallet: ethers.Wallet,
  actionBoxAddress: string,
  actionBoxABI: any[],
  solanaPublicKey: string,
  asset: string = JUPITER_LEND_TOKENS.USDC.address,
  amount: string = "1000000",
  action: "deposit" | "withdraw" = "deposit"
): Promise<UserActionResult> {
  console.log("🚀 Creating Solana Lend Action from Arbitrum User");
  console.log("=" .repeat(60));

  console.log("\n📝 Step 1: Get Jupiter Lend Transaction for Solana");
  console.log("-".repeat(60));
  console.log(`   Asset: ${asset}`);
  console.log(`   Amount: ${amount} (${parseInt(amount) / 10**6} tokens)`);
  console.log(`   Action: ${action}`);
  console.log(`   Solana Wallet: ${solanaPublicKey}`);

  const connection = new Connection(SOLANA_MAINNET_RPC);
  const assetPublicKey = new PublicKey(asset);
  const signerPublicKey = new PublicKey(solanaPublicKey);
  const amountBN = new BN(amount);

  const lendResult = await getJupiterLendDepositTransaction(
    assetPublicKey,
    amountBN,
    signerPublicKey,
    connection
  );
  console.log(`   ✅ Lend transaction created`);
  console.log(`      Transaction size: ${lendResult.transaction.serialize().length} bytes`);

  console.log("\n📝 Step 2: Encode & Upload to IPFS");
  console.log("-".repeat(60));
  const { ipfsHash, ipfsUrl } = await createActionFromJupiterLend(lendResult.transaction);
  console.log(`   ✅ IPFS: ${ipfsHash}`);

  console.log("\n📝 Step 4: Create Permit/Signature");
  console.log("-".repeat(60));
  const provider = new ethers.JsonRpcProvider(ARBITRUM_MAINNET_RPC || "https://arb1.arbitrum.io/rpc");
  const currentNonce = await getNonce(provider, actionBoxAddress, arbitrumWallet.address);
  const ipfsHashBytes = ethers.toUtf8Bytes(ipfsHash);
  const message = ethers.solidityPackedKeccak256(
    ["bytes", "address", "uint256"],
    [ipfsHashBytes, arbitrumWallet.address, currentNonce]
  );
  const permit = await arbitrumWallet.signMessage(ethers.getBytes(message));
  console.log(`   ✅ Permit created (signature length: ${permit.length})`);

  console.log("\n📝 Step 5: Create Action on Arbitrum Action Box");
  console.log("-".repeat(60));
  const actionBox = new ethers.Contract(actionBoxAddress, actionBoxABI, arbitrumWallet);
  
  const permitBytes = ethers.getBytes(permit);
  
  const tx = await actionBox.createActionWithPermit(ipfsHashBytes, permitBytes);
  console.log(`   Transaction sent: ${tx.hash}`);
  
  const receipt = await tx.wait();
  console.log(`   ✅ Transaction confirmed: ${receipt.hash}`);
  console.log(`   ✅ Explorer: https://arbiscan.io/tx/${receipt.hash}`);

  const actionCreatedEvent = receipt.logs
    .map((log: any) => {
      try {
        return actionBox.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((e: any) => e && (e.name === "ActionCreated" || e.name === "ActionCreatedWithPermit"));

  const actionId = actionCreatedEvent?.args.actionId?.toString() || "unknown";

  console.log(`\n✅ Action Created Successfully!`);
  console.log("=" .repeat(60));
  console.log(`   Action ID: ${actionId}`);
  console.log(`   Arbitrum TX: ${receipt.hash}`);
  console.log(`   IPFS Hash: ${ipfsHash}`);
  console.log(`   IPFS URL: ${ipfsUrl}`);

  return {
    actionId: Number(actionId),
    arbitrumTxHash: receipt.hash,
    ipfsHash,
    ipfsUrl,
    jupiterLend: {
      asset,
      amount,
      action,
    },
  };
}

async function getNonce(provider: ethers.Provider, actionBoxAddress: string, userAddress: string): Promise<number> {
  const actionBox = new ethers.Contract(
    actionBoxAddress,
    ["function getNonce(address user) external view returns (uint256)"],
    provider
  );
  return Number(await actionBox.getNonce(userAddress));
}

async function main() {
  const privateKey = process.env.ARBITRUM_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error("ARBITRUM_PRIVATE_KEY not set");
  }

  const provider = new ethers.JsonRpcProvider(ARBITRUM_MAINNET_RPC || "https://arb1.arbitrum.io/rpc");
  const wallet = new ethers.Wallet(privateKey, provider);

  const actionBoxAddress = process.env.ARBITRUM_ACTION_BOX_ADDRESS;
  if (!actionBoxAddress) {
    throw new Error("ARBITRUM_ACTION_BOX_ADDRESS not set");
  }

  const actionBoxABIPath = path.join(__dirname, "../artifacts/contracts/ActionBoxArbitrum.sol/ActionBoxArbitrum.json");
  if (!fs.existsSync(actionBoxABIPath)) {
    throw new Error(`Action Box ABI not found at ${actionBoxABIPath}. Please compile the contract first.`);
  }
  const artifact = JSON.parse(fs.readFileSync(actionBoxABIPath, "utf-8"));
  const actionBoxABI = artifact.abi;

  const solanaPublicKey = process.env.SOLANA_USER_PUBLIC_KEY || "11111111111111111111111111111111";

  const result = await createSolanaActionFromArbitrum(
    wallet,
    actionBoxAddress,
    actionBoxABI,
    solanaPublicKey
  );

  const outputPath = path.join(__dirname, "../user-action-result.json");
  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2));
  console.log(`\n✅ Result saved to: ${outputPath}`);
}

if (require.main === module) {
  main().catch(console.error);
}


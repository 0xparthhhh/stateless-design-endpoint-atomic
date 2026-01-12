import * as dotenv from "dotenv";
import { ethers } from "ethers";
import * as fs from "fs";
import * as path from "path";
import { ARBITRUM_TESTNET_RPC } from "../config/constants";

dotenv.config();

export async function createArbitrumWallet(): Promise<{ address: string; privateKey: string; mnemonic?: string }> {
  const wallet = ethers.Wallet.createRandom();
  
  const walletInfo = {
    address: wallet.address,
    privateKey: wallet.privateKey,
    mnemonic: wallet.mnemonic?.phrase,
  };

  return walletInfo;
}

export async function getArbitrumAirdrop(address: string, amount: string = "0.1"): Promise<string> {
  const provider = new ethers.JsonRpcProvider(ARBITRUM_TESTNET_RPC);
  
  const faucetPrivateKey = process.env.ARBITRUM_FAUCET_PRIVATE_KEY;
  if (!faucetPrivateKey) {
    console.log("⚠️  ARBITRUM_FAUCET_PRIVATE_KEY not set. Trying public faucet...");
    
    try {
      const faucetUrl = "https://faucet.triangleplatform.com/arbitrum/sepolia";
      const response = await fetch(faucetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          network: "arbitrum-sepolia",
          address: address,
        }),
      });

      if (response.ok) {
        const result = await response.json() as { txHash?: string };
        console.log("✅ Airdrop requested from public faucet");
        return result.txHash || "pending";
      }
    } catch (error) {
      console.log("⚠️  Public faucet failed, need manual funding");
    }

    throw new Error("Please fund the wallet manually or set ARBITRUM_FAUCET_PRIVATE_KEY");
  }

  const funder = new ethers.Wallet(faucetPrivateKey, provider);
  const balance = await provider.getBalance(funder.address);
  const amountWei = ethers.parseEther(amount);

  if (balance < amountWei) {
    throw new Error(`Insufficient balance in faucet. Need ${amount} ETH, have ${ethers.formatEther(balance)} ETH`);
  }

  console.log(`Funding ${address} with ${amount} ETH...`);
  const tx = await funder.sendTransaction({
    to: address,
    value: amountWei,
  });

  await tx.wait();
  console.log(`✅ Airdrop completed: ${tx.hash}`);
  return tx.hash;
}

async function main() {
  console.log("Creating Arbitrum testnet wallet...");
  const wallet = await createArbitrumWallet();

  console.log("\n✅ Wallet created:");
  console.log(`   Address: ${wallet.address}`);
  console.log(`   Private Key: ${wallet.privateKey}`);
  if (wallet.mnemonic) {
    console.log(`   Mnemonic: ${wallet.mnemonic}`);
  }

  const walletPath = path.join(__dirname, "../keypairs/arbitrum-wallet.json");
  fs.writeFileSync(walletPath, JSON.stringify(wallet, null, 2));
  console.log(`\n✅ Wallet saved to: ${walletPath}`);

  console.log("\nRequesting airdrop...");
  try {
    const txHash = await getArbitrumAirdrop(wallet.address);
    console.log(`✅ Airdrop transaction: ${txHash}`);
  } catch (error: any) {
    console.error(`⚠️  Airdrop failed: ${error.message}`);
    console.log(`\nPlease fund the wallet manually:`);
    console.log(`   Address: ${wallet.address}`);
    console.log(`   Network: Arbitrum Sepolia Testnet`);
    console.log(`   Faucet: https://faucet.triangleplatform.com/arbitrum/sepolia`);
  }

  const provider = new ethers.JsonRpcProvider(ARBITRUM_TESTNET_RPC);
  const balance = await provider.getBalance(wallet.address);
  console.log(`\nCurrent balance: ${ethers.formatEther(balance)} ETH`);
}

if (require.main === module) {
  main().catch(console.error);
}


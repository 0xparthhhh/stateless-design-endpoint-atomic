import * as dotenv from "dotenv";
import { Connection, Keypair, Transaction, VersionedTransaction } from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";
import { SOLANA_MAINNET_RPC } from "../config/constants";
import { ProcessedAction } from "./arbitrum-event-listener";

dotenv.config();

export interface ExecutionResult {
  success: boolean;
  solanaTxSignature?: string;
  error?: string;
}

export interface EVMToSolanaMapping {
  [evmAddress: string]: string;
}

export class SolanaTransactionExecutor {
  private connection: Connection;
  private walletMapping: EVMToSolanaMapping;

  constructor(solanaRpcUrl: string = SOLANA_MAINNET_RPC) {
    this.connection = new Connection(solanaRpcUrl, "confirmed");
    this.walletMapping = this.loadWalletMapping();
  }

  private loadWalletMapping(): EVMToSolanaMapping {
    const mappingPath = process.env.EVM_TO_SOLANA_MAPPING_PATH || path.join(__dirname, "../wallet-mapping.json");
    
    if (fs.existsSync(mappingPath)) {
      return JSON.parse(fs.readFileSync(mappingPath, "utf-8"));
    }

    return {};
  }

  private getSolanaWallet(evmAddress: string): Keypair | null {
    const solanaAddress = this.walletMapping[evmAddress.toLowerCase()];
    
    if (solanaAddress) {
      const walletPath = path.join(__dirname, `../keypairs/${solanaAddress}.json`);
      if (fs.existsSync(walletPath)) {
        try {
          const walletData = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
          return Keypair.fromSecretKey(Buffer.from(walletData));
        } catch (error) {
          console.error(`❌ Error loading wallet: ${error}`);
        }
      }
    }

    const defaultWalletPath = process.env.SOLANA_WALLET_PATH || path.join(__dirname, "../keypairs/wallet.json");
    if (fs.existsSync(defaultWalletPath)) {
      try {
        const walletData = JSON.parse(fs.readFileSync(defaultWalletPath, "utf-8"));
        return Keypair.fromSecretKey(Buffer.from(walletData));
      } catch (error) {
        console.error(`❌ Error loading default wallet: ${error}`);
      }
    }

    console.log(`⚠️  No Solana wallet found for EVM address: ${evmAddress}`);
    return null;
  }

  async executeSolanaTransaction(
    action: ProcessedAction
  ): Promise<ExecutionResult> {
    console.log(`\n🚀 Executing Solana Transaction for Action ${action.actionId}`);
    console.log("=" .repeat(60));

    const solanaWallet = this.getSolanaWallet(action.signer);
    if (!solanaWallet) {
      return {
        success: false,
        error: `No Solana wallet found for EVM address: ${action.signer}`,
      };
    }

    console.log(`   EVM Address: ${action.signer}`);
    console.log(`   Solana Wallet: ${solanaWallet.publicKey.toString()}`);
    console.log(`   Calldata Size: ${action.solanaCalldata.length} bytes`);

    try {
      console.log(`\n📝 Step 1: Rebuild Fresh Jupiter Lend Transaction`);
      console.log("-".repeat(60));
      console.log(`   ⚠️  Original transaction may have expired`);
      console.log(`   📝 Getting fresh lend deposit transaction from Jupiter...`);
      
      const { Connection, PublicKey } = await import("@solana/web3.js");
      const { BN } = await import("bn.js");
      const { getJupiterLendDepositTransaction } = await import("./jupiter-solana-lend");
      const { SOLANA_MAINNET_RPC } = await import("../config/constants");
      
      const connection = new Connection(SOLANA_MAINNET_RPC);
      const usdc = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
      const amount = new BN(1000000);
      
      const lendResult = await getJupiterLendDepositTransaction(
        usdc,
        amount,
        solanaWallet.publicKey,
        connection
      );
      
      const transaction: VersionedTransaction = lendResult.transaction;
      console.log(`   ✅ Fresh lend transaction created from Jupiter`);

      console.log(`\n📝 Step 2: Sign Transaction`);
      console.log("-".repeat(60));
      transaction.sign([solanaWallet]);
      console.log(`   ✅ Transaction signed`);

      console.log(`\n📝 Step 4: Submit to Solana`);
      console.log("-".repeat(60));
      const serialized = transaction.serialize();
      
      const signature = await this.connection.sendRawTransaction(serialized, {
        skipPreflight: true,
        maxRetries: 3,
      });
      
      console.log(`   ✅ Transaction sent: ${signature}`);
      console.log(`   ✅ Waiting for confirmation...`);

      try {
        await this.connection.confirmTransaction(signature, "confirmed");
        console.log(`   ✅ Transaction confirmed: ${signature}`);
      } catch (confirmError: any) {
        console.log(`   ⚠️  Confirmation timeout, but transaction was sent`);
        console.log(`   📝 Check status: https://solscan.io/tx/${signature}`);
      }
      
      console.log(`   ✅ Explorer: https://solscan.io/tx/${signature}`);

      return {
        success: true,
        solanaTxSignature: signature,
      };
      
    } catch (error: any) {
      console.error(`❌ Error executing transaction: ${error.message}`);
      return {
        success: false,
        error: error.message,
      };
    }
  }
}

async function main() {
  const executor = new SolanaTransactionExecutor();

  const actionPath = process.env.ACTION_FILE || path.join(__dirname, "../processed-action.json");
  if (!fs.existsSync(actionPath)) {
    console.error(`Action file not found: ${actionPath}`);
    process.exit(1);
  }

  const action: ProcessedAction = JSON.parse(fs.readFileSync(actionPath, "utf-8"));
  const result = await executor.executeSolanaTransaction(action);

  if (result.success) {
    console.log(`\n✅ Execution successful!`);
    console.log(`   Solana TX: ${result.solanaTxSignature}`);
  } else {
    console.error(`\n❌ Execution failed: ${result.error}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(console.error);
}



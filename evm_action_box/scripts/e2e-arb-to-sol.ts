import * as dotenv from "dotenv";
import { ethers } from "ethers";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BN } from "bn.js";
import * as fs from "fs";
import * as path from "path";
import { createSolanaActionFromArbitrum } from "./user-create-solana-action";
import { ArbitrumEventListener, ProcessedAction } from "./arbitrum-event-listener";
import { SolanaTransactionExecutor } from "./solana-tx-executor";
import { ARBITRUM_MAINNET_RPC, SOLANA_MAINNET_RPC } from "../config/constants";

dotenv.config();

async function deployActionBoxOnArbitrum(provider: ethers.Provider, deployerKey: string): Promise<{ address: string; abi: any[] }> {
  console.log("\n📝 Step 0: Deploy Action Box Contract on Arbitrum");
  console.log("=" .repeat(60));

  const contractArtifactPath = path.join(__dirname, "../artifacts/contracts/ActionBoxArbitrum.sol/ActionBoxArbitrum.json");
  
  if (!fs.existsSync(contractArtifactPath)) {
    throw new Error(`Contract artifact not found. Please compile: npx hardhat compile`);
  }

  const artifact = JSON.parse(fs.readFileSync(contractArtifactPath, "utf-8"));
  const deployer = new ethers.Wallet(deployerKey, provider);
  
  const balance = await provider.getBalance(deployer.address);
  console.log(`   Deployer: ${deployer.address}`);
  console.log(`   Balance: ${ethers.formatEther(balance)} ETH`);

  const deploymentFile = path.join(__dirname, "../arbitrum-action-box-deployment.json");
  if (fs.existsSync(deploymentFile)) {
    const deployment = JSON.parse(fs.readFileSync(deploymentFile, "utf-8"));
    console.log(`   ✅ Using existing deployment: ${deployment.address}`);
    return { address: deployment.address, abi: artifact.abi };
  }
  
  if (balance < ethers.parseEther("0.0005")) {
    throw new Error(`Insufficient balance. Need 0.0005 ETH, have ${ethers.formatEther(balance)} ETH`);
  }

  console.log("   Deploying ActionBoxArbitrum contract...");
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const contract = await factory.deploy();
  
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const txHash = contract.deploymentTransaction()?.hash || "";

  console.log(`   ✅ Deployed at: ${address}`);
  console.log(`   ✅ TX Hash: ${txHash}`);
  console.log(`   ✅ Explorer: https://arbiscan.io/address/${address}`);

  return { address, abi: artifact.abi };
}

async function endToEndFlow() {
  console.log("🚀 End-to-End Flow: Arbitrum User → Jupiter Swap → Solana Execution");
  console.log("=" .repeat(60));
  console.log();

  const privateKey = process.env.ARBITRUM_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error("ARBITRUM_PRIVATE_KEY not set");
  }

  const provider = new ethers.JsonRpcProvider(ARBITRUM_MAINNET_RPC || "https://arb1.arbitrum.io/rpc");
  const wallet = new ethers.Wallet(privateKey, provider);

  let actionBoxAddress = process.env.ARBITRUM_ACTION_BOX_ADDRESS;
  let actionBoxABI: any[];

  const actionBoxABIPath = path.join(__dirname, "../artifacts/contracts/ActionBoxArbitrum.sol/ActionBoxArbitrum.json");
  if (!fs.existsSync(actionBoxABIPath)) {
    throw new Error(`Action Box ABI not found. Please compile the contract first: npx hardhat compile`);
  }
  const artifact = JSON.parse(fs.readFileSync(actionBoxABIPath, "utf-8"));
  actionBoxABI = artifact.abi;

  if (!actionBoxAddress) {
    const deployment = await deployActionBoxOnArbitrum(provider, privateKey);
    actionBoxAddress = deployment.address;
    actionBoxABI = deployment.abi;
    
    const deploymentInfo = {
      chainId: 42161,
      address: actionBoxAddress,
      deployedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(__dirname, "../arbitrum-action-box-deployment.json"),
      JSON.stringify(deploymentInfo, null, 2)
    );
  }

  const solanaWalletPath = process.env.SOLANA_WALLET_PATH || path.join(__dirname, "../keypairs/wallet.json");
  if (!fs.existsSync(solanaWalletPath)) {
    throw new Error(`Solana wallet not found at ${solanaWalletPath}`);
  }
  const solanaWallet = Keypair.fromSecretKey(
    Buffer.from(JSON.parse(fs.readFileSync(solanaWalletPath, "utf-8")))
  );
  const solanaPublicKey = solanaWallet.publicKey.toString();

  console.log("📝 Phase 1: User Creates Action on Arbitrum");
  console.log("=" .repeat(60));
  
  const connection = new Connection(SOLANA_MAINNET_RPC);
  const usdc = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  const amountBN = new BN(1000000);
  
  const { getJupiterLendDepositTransaction } = await import("./jupiter-solana-lend");
  const lendResult = await getJupiterLendDepositTransaction(
    usdc,
    amountBN,
    new PublicKey(solanaPublicKey),
    connection
  );
  const originalCalldata = Buffer.from(lendResult.transaction.serialize());
  
  const userResult = await createSolanaActionFromArbitrum(
    wallet,
    actionBoxAddress,
    actionBoxABI,
    solanaPublicKey
  );

  console.log("\n\n📝 Phase 2: Event Listener Processes Action");
  console.log("=" .repeat(60));
  
  console.log("   Fetching ActionCreated event from transaction...");
  console.log(`   Action ID: ${userResult.actionId}`);
  console.log(`   Arbitrum TX: ${userResult.arbitrumTxHash}`);
  console.log(`   Waiting 5 seconds for event to be indexed...`);
  
  await new Promise(resolve => setTimeout(resolve, 5000));

  const listener = new ArbitrumEventListener(actionBoxAddress, actionBoxABI);
  
  console.log("   Querying transaction for events...");
  const txReceipt = await provider.getTransactionReceipt(userResult.arbitrumTxHash);
  if (!txReceipt) {
    throw new Error("Transaction receipt not found");
  }

  const actionBoxContract = new ethers.Contract(actionBoxAddress, actionBoxABI, provider);
  const events = await actionBoxContract.queryFilter(
    actionBoxContract.filters.ActionCreatedWithPermit(),
    txReceipt.blockNumber,
    txReceipt.blockNumber
  );

  if (events.length === 0) {
    throw new Error("No ActionCreatedWithPermit event found in transaction");
  }

  const event = events[0] as any;
  if (!event.args) {
    throw new Error("Event args not found");
  }

  const eventData = {
    actionId: event.args[0].toString(),
    signer: event.args[1],
    ipfsHash: event.args[2],
    permit: event.args[3],
    nonce: event.args[4].toString(),
    timestamp: event.args[5].toString(),
  };

  console.log(`   ✅ Event found: Action ID ${eventData.actionId}`);

  const ipfsHash = ethers.hexlify(eventData.ipfsHash);
  const ipfsHashString = ipfsHash.slice(2);
  
  console.log("   Fetching calldata from IPFS...");
  const { fetchFromIPFS } = await import("./utils/ipfs");
  
  let calldata: Buffer | null = null;
  const ipfsHashToUse = userResult.ipfsHash || ipfsHashString;
  console.log(`   📝 Using IPFS hash: ${ipfsHashToUse}`);
  
  let retries = 3;
  
  while (retries > 0 && !calldata) {
    try {
      console.log(`   🔄 Attempt ${4 - retries}/3...`);
      const ipfsUrl = `https://ipfs.io/ipfs/${ipfsHashToUse}`;
      const response = await fetch(ipfsUrl, { 
        signal: AbortSignal.timeout(30000) 
      } as any);
      
      if (!response.ok) {
        throw new Error(`IPFS gateway failed: ${response.status}`);
      }
      
      const arrayBuffer = await response.arrayBuffer();
      calldata = Buffer.from(arrayBuffer);
      console.log("   ✅ Calldata fetched from IPFS");
      break;
    } catch (error: any) {
      retries--;
      if (retries > 0) {
        console.log(`   ⚠️  Attempt failed: ${error.message}, retrying in 3 seconds...`);
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }
  }
  
  if (!calldata) {
    console.log(`   ⚠️  All IPFS fetch attempts failed`);
    console.log(`   📦 Using original calldata from Phase 1...`);
    calldata = originalCalldata;
    console.log("   ✅ Using original calldata");
  }

  const { decodeAction } = await import("./utils/action-encoder");
  const decoded = decodeAction(Buffer.from(calldata));
  const solanaTxBuffer = decoded.data;
  
  const action: ProcessedAction = {
    actionId: eventData.actionId,
    signer: eventData.signer,
    solanaCalldata: solanaTxBuffer,
    ipfsHash: ipfsHashString,
    nonce: eventData.nonce,
    timestamp: eventData.timestamp,
  };

  console.log(`\n✅ Event processed successfully`);

  console.log("\n\n📝 Phase 3: Execute on Solana");
  console.log("=" .repeat(60));
  
  const executor = new SolanaTransactionExecutor();
  const executionResult = await executor.executeSolanaTransaction(action);

  if (!executionResult.success) {
    throw new Error(`Solana execution failed: ${executionResult.error}`);
  }

  console.log("\n\n🎉 End-to-End Flow Completed Successfully!");
  console.log("=" .repeat(60));
  console.log(`\n📊 Summary:`);
  console.log(`   Arbitrum User: ${wallet.address}`);
  console.log(`   Arbitrum TX: ${userResult.arbitrumTxHash}`);
  console.log(`   Action ID: ${userResult.actionId}`);
  console.log(`   IPFS Hash: ${userResult.ipfsHash}`);
  console.log(`   Solana TX: ${executionResult.solanaTxSignature}`);
  console.log(`\n   View Arbitrum: https://arbiscan.io/tx/${userResult.arbitrumTxHash}`);
  console.log(`   View Solana: https://solscan.io/tx/${executionResult.solanaTxSignature}`);

  const finalResult = {
    arbitrum: {
      user: wallet.address,
      txHash: userResult.arbitrumTxHash,
      actionId: userResult.actionId,
      ipfsHash: userResult.ipfsHash,
    },
    solana: {
      txSignature: executionResult.solanaTxSignature,
      actionId: action.actionId,
    },
    completedAt: new Date().toISOString(),
  };

  fs.writeFileSync(
    path.join(__dirname, "../e2e-arb-to-sol-result.json"),
    JSON.stringify(finalResult, null, 2)
  );

  console.log(`\n✅ Full result saved to: e2e-arb-to-sol-result.json`);

  return executionResult.solanaTxSignature;
}

if (require.main === module) {
  endToEndFlow().catch((error) => {
    console.error("❌ Error in end-to-end flow:", error);
    process.exit(1);
  });
}

export { endToEndFlow };


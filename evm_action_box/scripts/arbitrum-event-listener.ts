import * as dotenv from "dotenv";
import { ethers } from "ethers";
import * as fs from "fs";
import * as path from "path";
import { fetchFromIPFS } from "./utils/ipfs";
import { decodeAction } from "./utils/action-encoder";
import { ARBITRUM_MAINNET_RPC } from "../config/constants";

dotenv.config();

interface ActionCreatedEvent {
  actionId: bigint;
  signer: string;
  calldata: string;
  nonce: bigint;
  timestamp: bigint;
  permit?: string;
}

export interface ProcessedAction {
  actionId: string;
  signer: string;
  solanaCalldata: Buffer;
  ipfsHash: string;
  nonce: string;
  timestamp: string;
}

export class ArbitrumEventListener {
  private provider: ethers.Provider;
  private actionBox: ethers.Contract;
  private isListening: boolean = false;

  constructor(actionBoxAddress: string, actionBoxABI: any[]) {
    this.provider = new ethers.JsonRpcProvider(ARBITRUM_MAINNET_RPC || "https://arb1.arbitrum.io/rpc");
    this.actionBox = new ethers.Contract(actionBoxAddress, actionBoxABI, this.provider);
  }

  async listenForActions(
    onActionCreated: (action: ProcessedAction) => Promise<void>,
    startBlock?: number
  ): Promise<void> {
    if (this.isListening) {
      console.log("⚠️  Already listening for events");
      return;
    }

    this.isListening = true;
    console.log("👂 Listening for ActionCreated events from Arbitrum Action Box...");
    console.log(`   Contract: ${await this.actionBox.getAddress()}`);
    console.log(`   Start Block: ${startBlock || "latest"}`);

    const filter = this.actionBox.filters.ActionCreated();
    
    this.actionBox.on(filter, async (
      actionId: bigint,
      signer: string,
      calldata: string,
      nonce: bigint,
      timestamp: bigint,
      event: any
    ) => {
      try {
        console.log(`\n🔔 ActionCreated event detected:`);
        console.log(`   Action ID: ${actionId.toString()}`);
        console.log(`   Signer: ${signer}`);
        console.log(`   Nonce: ${nonce.toString()}`);
        console.log(`   Block: ${event.blockNumber}`);

        await this.processAction({
          actionId,
          signer,
          calldata,
          nonce,
          timestamp,
        }, onActionCreated);
      } catch (error: any) {
        console.error(`❌ Error processing action ${actionId}:`, error.message);
      }
    });

    console.log("✅ Event listener started. Waiting for events...");
  }

  async processAction(
    event: ActionCreatedEvent,
    onActionCreated: (action: ProcessedAction) => Promise<void>
  ): Promise<void> {
    console.log(`\n📝 Processing Action ${event.actionId.toString()}`);
    console.log("-".repeat(60));

    const ipfsHash = ethers.toUtf8String(event.calldata);
    console.log(`   IPFS Hash: ${ipfsHash}`);

    console.log(`📥 Fetching calldata from IPFS...`);
    const ipfsData = await fetchFromIPFS(ipfsHash);
    console.log(`   ✅ Fetched ${ipfsData.length} bytes from IPFS`);

    console.log(`🔍 Decoding Action Standard Format...`);
    const decoded = decodeAction(ipfsData);
    console.log(`   ✅ Decoded:`);
    console.log(`      Action Type: ${decoded.actionType}`);
    console.log(`      Target: ${decoded.target}`);
    console.log(`      Value: ${decoded.value}`);
    console.log(`      Data Length: ${decoded.data.length} bytes`);

    const processedAction: ProcessedAction = {
      actionId: event.actionId.toString(),
      signer: event.signer,
      solanaCalldata: decoded.data,
      ipfsHash,
      nonce: event.nonce.toString(),
      timestamp: event.timestamp.toString(),
    };

    await onActionCreated(processedAction);
  }

  stop(): void {
    this.isListening = false;
    this.actionBox.removeAllListeners();
    console.log("🛑 Event listener stopped");
  }
}

async function main() {
  const actionBoxAddress = process.env.ARBITRUM_ACTION_BOX_ADDRESS;
  if (!actionBoxAddress) {
    throw new Error("ARBITRUM_ACTION_BOX_ADDRESS not set");
  }

  const actionBoxABIPath = path.join(__dirname, "../artifacts/contracts/ActionBoxArbitrum.sol/ActionBoxArbitrum.json");
  if (!fs.existsSync(actionBoxABIPath)) {
    throw new Error(`Action Box ABI not found. Please compile the contract first.`);
  }
  const artifact = JSON.parse(fs.readFileSync(actionBoxABIPath, "utf-8"));

  const listener = new ArbitrumEventListener(actionBoxAddress, artifact.abi);

  await listener.listenForActions(async (action) => {
    console.log(`\n✅ Action processed: ${action.actionId}`);
    console.log(`   Ready for Solana execution`);
  });

  process.on("SIGINT", () => {
    listener.stop();
    process.exit(0);
  });
}

if (require.main === module) {
  main().catch(console.error);
}



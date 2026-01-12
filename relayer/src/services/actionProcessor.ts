import { ethers } from 'ethers';
import { StatelessActionEvent } from './solanaListener';
import { CubistExecutorService } from '../../services/cubistExecutor.js';
import { CalldataDecoder } from '../utils/calldataDecoder';
import { ActionExecutors } from './actionExecutors';
import { isIPFSURL, fetchFromIPFS } from '../utils/ipfsFetcher';
import { runPreflightChecks } from '../utils/preflightChecks';
import { retry } from '../utils/retry';

/**
 * Service for processing actions from Solana and relaying them through Cubist on EVM chains
 * 
 * Uses the Action Standard Format to decode and execute actions:
 * - actionType: uint8 (1 byte)
 * - target: address (20 bytes)
 * - value: uint256 (32 bytes)
 * - dataLength: uint16 (2 bytes)
 * - data: bytes (variable length)
 */
export class ActionProcessor {
  private baseProvider: ethers.Provider;
  private chainId?: number;

  constructor(baseRpcUrl: string, chainId?: number) {
    this.baseProvider = new ethers.JsonRpcProvider(baseRpcUrl);
    this.chainId = chainId;
  }

  /**
   * Process an ActionCreated event:
   * 1. Get or provision EVM wallet for the Solana signer via Cubist
   * 2. Decode calldata using Action Standard Format
   * 3. Execute the action through Cubist-signed transaction
   */
  async processAction(
    event: StatelessActionEvent,
    signature: string
  ): Promise<{ evmAddress: string; txHash: string }> {
    const solanaAddress = event.signer.toBase58();

    console.log(`\n=== Processing Action ${event.actionId} ===`);
    console.log(`Solana user: ${solanaAddress}`);
    console.log(`Calldata length: ${event.calldata.length} bytes`);
    console.log(`Nonce: ${event.nonce}`);

    // Step 0: Check if calldata is an IPFS URL and fetch if needed
    let actualCalldata = event.calldata;
    if (isIPFSURL(event.calldata)) {
      console.log(`📦 Calldata is stored on IPFS, fetching...`);
      try {
        actualCalldata = await retry(
          async () => {
            return await fetchFromIPFS(event.calldata);
          },
          {
            maxAttempts: 5,
            delayMs: 2000,
            backoffMultiplier: 1.5,
            onRetry: (attempt, error) => {
              console.log(`⚠️  IPFS fetch attempt ${attempt}/5 failed: ${error.message}, retrying...`);
            },
          }
        );
        console.log(`✅ Fetched calldata from IPFS: ${actualCalldata.length} bytes`);
      } catch (error: any) {
        throw new Error(`Failed to fetch calldata from IPFS after multiple attempts: ${error.message}`);
      }
    }

    // Step 1: Get or provision EVM wallet for this Solana user via Cubist
    const wallet = await CubistExecutorService.getOrProvisionWallet(solanaAddress, this.chainId);
    const evmAddress = wallet.evmAddress;
    console.log(`EVM address: ${evmAddress} (${wallet.created ? 'created' : 'existing'})`);

    // Step 3: Decode calldata using Action Standard Format
    let decodedAction;
    try {
      decodedAction = CalldataDecoder.decodeAction(actualCalldata);
      console.log(`Decoded action:`);
      console.log(`  Type: ${CalldataDecoder.getActionTypeName(decodedAction.actionType)} (${decodedAction.actionType})`);
      console.log(`  Target: ${decodedAction.target}`);
      console.log(`  Value: ${decodedAction.value.toString()} wei`);
      console.log(`  Data length: ${ethers.getBytes(decodedAction.data).length} bytes`);
    } catch (error: any) {
      throw new Error(`Failed to decode calldata: ${error.message}`);
    }

    // Step 4: Validate action
    const validation = ActionExecutors.validateAction(decodedAction);
    if (!validation.valid) {
      throw new Error(`Invalid action: ${validation.error}`);
    }

    // Step 4.5: Perform balance/allowance preflight checks on the EVM wallet
    const preflight = await runPreflightChecks({
      provider: this.baseProvider,
      safeAddress: evmAddress, // Use EVM address for checks
      action: decodedAction,
    });

    for (const line of preflight.logs) {
      console.log(line);
    }

    if (!preflight.passed) {
      console.error('❌ Preflight checks failed:');
      for (const failure of preflight.failures) {
        console.error(`   - ${failure}`);
      }
      throw new Error('Preflight checks failed; skipping action execution');
    }

    // Step 5: Execute the action through Cubist
    const result = await ActionExecutors.executeAction(solanaAddress, decodedAction, this.chainId);

    if (!result.success) {
      throw new Error(`Action execution failed: ${result.error}`);
    }

    console.log(`✅ Action ${event.actionId} executed successfully`);
    console.log(`   Transaction hash: ${result.txHash}`);

    return {
      evmAddress: result.evmAddress,
      txHash: result.txHash!,
    };
  }

  /**
   * Alternative: If calldata is just the function call data (no to/value prefix)
   * You can specify the target contract separately
   */
  async processActionWithTarget(
    event: StatelessActionEvent,
    targetContract: string,
    value: bigint = 0n
  ): Promise<{ evmAddress: string; txHash: string }> {
    const solanaAddress = event.signer.toBase58();

    console.log(`Processing action ${event.actionId} from Solana user ${solanaAddress}`);
    console.log(`Target contract: ${targetContract}`);
    console.log(`Calldata length: ${event.calldata.length} bytes`);

    // Get or provision EVM wallet
    const wallet = await CubistExecutorService.getOrProvisionWallet(solanaAddress, this.chainId);
    const evmAddress = wallet.evmAddress;
    console.log(`EVM address for ${solanaAddress}: ${evmAddress}`);

    // Convert calldata to hex
    const data = ethers.hexlify(event.calldata);

    // Execute transaction via Cubist
    const txHash = await CubistExecutorService.executeTransaction(
      solanaAddress,
      targetContract,
      data,
      value,
      this.chainId
    );

    console.log(`Successfully relayed transaction ${txHash} for action ${event.actionId}`);
    return {
      evmAddress,
      txHash,
    };
  }
}


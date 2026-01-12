import { ethers } from "ethers";
import { encode as rlpEncode } from "@ethersproject/rlp";
import { CubistService } from "./cubist";
import { ActionEncoderService } from "./actionEncoder";
import { IPFSService } from "./ipfs";
import { ChainConfigManager, ChainType } from "../config/chains";

/**
 * EVM Executor Service
 * Executes EVM transactions on Arbitrum using Cubist CLI for signing
 */
export class EVMExecutorService {
  private provider: ethers.JsonRpcProvider;
  private chainId: number;
  private destinationChainConfig;

  constructor(destinationChainId?: string) {
    // Use provided chain or default to configured destination chain
    this.destinationChainConfig = destinationChainId
      ? ChainConfigManager.getChain(destinationChainId)
      : ChainConfigManager.getDestinationChain();
    
    if (this.destinationChainConfig.type !== ChainType.EVM) {
      throw new Error(`Destination chain must be EVM, got: ${this.destinationChainConfig.type}`);
    }
    
    if (!this.destinationChainConfig.chainId) {
      throw new Error(`Destination chain must have chainId`);
    }
    
    this.provider = new ethers.JsonRpcProvider(this.destinationChainConfig.rpcUrl);
    this.chainId = this.destinationChainConfig.chainId;
  }

  /**
   * Execute action on Arbitrum after signing with Cubist CLI
   * @param evmAddress - EVM address (from Cubist)
   * @param keyId - Cubist key ID for signing
   * @param calldata - Action calldata (decoded from Solana Action Box event)
   * @returns Transaction hash
   */
  async executeAction(
    evmAddress: string,
    keyId: string,
    calldata: Buffer | string
  ): Promise<{ txHash: string; nonce: number }> {
    // Decode action if it's in Action Standard Format
    let decodedAction;
    try {
      const calldataBuffer = typeof calldata === "string" 
        ? Buffer.from(calldata.startsWith("0x") ? calldata.slice(2) : calldata, "hex")
        : calldata;
      
      decodedAction = ActionEncoderService.decodeAction(calldataBuffer);
      
      console.log(`   Decoded action:`);
      console.log(`     Type: ${decodedAction.actionType} (EXECUTE)`);
      console.log(`     Target: ${decodedAction.target}`);
      console.log(`     Value: ${decodedAction.value.toString()} wei`);
      console.log(`     Data length: ${decodedAction.data.length} bytes`);
    } catch (error) {
      // If decoding fails, assume it's raw calldata
      console.log(`   Calldata is not in Action Standard Format, using as raw calldata`);
      const calldataBuffer = typeof calldata === "string"
        ? Buffer.from(calldata.startsWith("0x") ? calldata.slice(2) : calldata, "hex")
        : calldata;
      
      decodedAction = {
        actionType: ActionEncoderService.ActionType.EXECUTE,
        target: "", // Will be determined from calldata or provided separately
        value: 0n,
        data: calldataBuffer,
      };
    }

    // Check if calldata is IPFS URL
    let actualCalldata = decodedAction.data;
    const calldataStr = actualCalldata.toString("utf-8");
    if (calldataStr.startsWith("ipfs://")) {
      const ipfsHash = calldataStr.replace("ipfs://", "");
      console.log(`   Fetching calldata from IPFS: ${ipfsHash}`);
      actualCalldata = await IPFSService.fetchFromIPFS(ipfsHash);
      // Re-decode if needed
      try {
        decodedAction = ActionEncoderService.decodeAction(actualCalldata);
      } catch {
        // Keep as raw calldata
      }
    }

    // Get nonce for the transaction
    const nonce = await this.provider.getTransactionCount(evmAddress, "pending");
    console.log(`   Current nonce: ${nonce}`);

    // Get gas price
    const feeData = await this.provider.getFeeData();
    const gasPrice = feeData.gasPrice || feeData.maxFeePerGas || 0n;
    console.log(`   Gas price: ${gasPrice.toString()} wei`);

    // Build transaction
    const target = decodedAction.target || ethers.ZeroAddress;
    const value = decodedAction.value || 0n;
    const data = ethers.hexlify(actualCalldata);

    const transaction = {
      to: target,
      value,
      data,
      nonce,
      gasLimit: 500000, // Estimate gas or use a safe default
      gasPrice,
      chainId: this.chainId,
    };

    // Serialize transaction (without signature)
    const serializedTx = ethers.Transaction.from(transaction).unsignedSerialized;
    
    // Get transaction hash (this is what gets signed)
    const txHash = ethers.keccak256(serializedTx);
    console.log(`   Transaction hash: ${txHash}`);

    // Sign transaction hash with Cubist CLI
    console.log(`   Signing transaction with Cubist CLI (keyId: ${keyId})...`);
    const signature = CubistService.signEVMTransaction(keyId, txHash);
    console.log(`   Signature: ${signature}`);

    // Parse signature (r, s, v)
    const sig = ethers.Signature.from(signature);
    
    // Calculate v for EIP-155: v = chainId * 2 + 35 + (recovery id)
    // Recovery id is typically 0 or 1 (sig.v - 27)
    const recoveryId = sig.v - 27;
    const v = BigInt(this.chainId) * 2n + 35n + BigInt(recoveryId);
    
    // Prepare transaction fields for RLP encoding
    // RLP format: [nonce, gasPrice, gasLimit, to, value, data, v, r, s]
    const nonceHex = ethers.toBeHex(transaction.nonce || 0, 1);
    const gasPriceHex = ethers.toBeHex(transaction.gasPrice || 0n, 1);
    const gasLimitHex = ethers.toBeHex(transaction.gasLimit || 21000n, 1);
    const toHex = transaction.to || "0x";
    const valueHex = ethers.toBeHex(transaction.value || 0n, 1);
    const dataHex = transaction.data || "0x";
    const vHex = ethers.toBeHex(v, 1);
    
    // RLP encode the transaction
    const rlpFields = [
      nonceHex,
      gasPriceHex,
      gasLimitHex,
      toHex,
      valueHex,
      dataHex,
      vHex,
      sig.r,
      sig.s,
    ];
    
    // RLP encode using @ethersproject/rlp
    const rlpEncoded = rlpEncode(rlpFields);
    const signedTx = ethers.hexlify(rlpEncoded);

    // Send transaction
    console.log(`   Sending transaction to ${this.destinationChainConfig.name}...`);
    const txResponse = await this.provider.broadcastTransaction(signedTx);
    console.log(`   ✅ Transaction sent: ${txResponse.hash}`);

    // Wait for confirmation
    console.log(`   Waiting for confirmation...`);
    const receipt = await txResponse.wait();
    console.log(`   ✅ Transaction confirmed at block ${receipt?.blockNumber}`);

    return {
      txHash: txResponse.hash,
      nonce,
    };
  }
}


import { ethers } from 'ethers';
import { execSync } from 'child_process';

/**
 * Cubist Executor Service
 * 
 * Handles EVM transaction execution using Cubist/CubeSigner
 * - Gets EVM address for Solana user via Cubist policy
 * - Signs transactions using CubeSigner CLI
 * - Executes transactions on EVM chains
 */
export class CubistExecutorService {
  private static rpcUrl: string | null = null;
  private static policyKeyId: string | null = null;
  private static policyName: string = 'skate_wallet_provisioner';

  /**
   * Initialize the Cubist executor service
   */
  static initialize(
    rpcUrl: string,
    policyKeyId?: string,
    policyName?: string
  ): void {
    this.rpcUrl = rpcUrl;
    this.policyKeyId = policyKeyId || process.env.CUBIST_POLICY_KEY_ID || null;
    if (policyName) {
      this.policyName = policyName;
    } else if (process.env.CUBIST_POLICY_NAME) {
      this.policyName = process.env.CUBIST_POLICY_NAME;
    }
  }

  /**
   * Get or provision EVM wallet for a Solana address
   * Uses Cubist policy to get/create the mapping
   * 
   * @param solanaPubkey Solana public key (base58 string)
   * @param chainId Optional chain ID (default: all chains)
   * @returns EVM address and key ID
   */
  static async getOrProvisionWallet(
    solanaPubkey: string,
    chainId?: number
  ): Promise<{ evmAddress: string; keyId: string; created: boolean }> {
    if (!this.policyKeyId) {
      throw new Error('CUBIST_POLICY_KEY_ID not set');
    }

    const chainIds = chainId ? [chainId] : [1, 137, 42161];

    try {
      // Try to get existing mapping
      const mapping = this.invokePolicy('get', this.policyKeyId, {
        action: 'get',
        solana_pubkey: solanaPubkey,
        chain_ids: chainIds,
      });

      if (mapping.success && mapping.default_address) {
        // Wallet exists - return it
        const evmAddress = chainId && mapping.chain_mappings?.[chainId]
          ? mapping.chain_mappings[chainId]
          : mapping.default_address;

        const keyId = `Key#${evmAddress}`;

        return { evmAddress, keyId, created: false };
      }
    } catch (error) {
      // Mapping doesn't exist - create new wallet
      console.log('Mapping not found, provisioning new wallet atomically...');
    }

    // Atomic provisioning: Create key + Store mapping
    // Step 1: Create EVM key
    const key = this.createEVMKey(solanaPubkey);
    const evmAddress = key.material_id; // material_id is the EVM address

    // Step 2: Store mapping atomically
    try {
      const mappingResult = this.invokePolicy('store', this.policyKeyId, {
        action: 'store',
        solana_pubkey: solanaPubkey,
        chain_ids: chainIds,
        evm_address: evmAddress,
      });

      if (!mappingResult.success) {
        console.warn(`Mapping store returned non-success: ${JSON.stringify(mappingResult)}`);
      }
    } catch (error: any) {
      console.warn(`Mapping store failed but key created: ${error.message}`);
    }

    return {
      evmAddress,
      keyId: key.key_id,
      created: true,
    };
  }

  /**
   * Create an EVM key via CubeSigner CLI
   */
  private static createEVMKey(identifier: string): {
    key_id: string;
    material_id: string;
    key_type: string;
    metadata?: { name: string };
    purpose: string;
  } {
    const name = `EVM_${identifier.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const command = `cs key create --key-type secp --metadata '{"name":"${name}"}'`;

    try {
      const output = execSync(command, { encoding: 'utf-8' });
      const result = JSON.parse(output);

      if (result.keys && result.keys.length > 0) {
        return result.keys[0];
      }
      throw new Error('No keys returned from CubeSigner');
    } catch (error: any) {
      throw new Error(`Failed to create EVM key: ${error.message}`);
    }
  }

  /**
   * Invoke Cubist WASM policy
   */
  private static invokePolicy(
    action: 'store' | 'get' | 'update',
    keyId: string,
    payload: any
  ): any {
    const command = `cs policy invoke --name "${this.policyName}" --key-id "${keyId}" '${JSON.stringify(payload)}'`;

    try {
      const output = execSync(command, { encoding: 'utf-8' });

      // Parse response
      try {
        const jsonMatch = output.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]);
        }
      } catch {
        const responseMatch = output.match(/Response:\s*(\{[\s\S]*\})/);
        if (responseMatch) {
          return JSON.parse(responseMatch[1]);
        }
      }

      return { raw: output };
    } catch (error: any) {
      throw new Error(`Policy invocation failed: ${error.message}`);
    }
  }

  /**
   * Sign an EVM transaction using CubeSigner
   * 
   * @param keyId CubeSigner key ID (format: Key#0x...)
   * @param transactionHash Hash of the EVM transaction to sign
   * @returns Hex signature (r, s, v)
   */
  static signEVMTransaction(keyId: string, transactionHash: string): string {
    const hashForSigning = transactionHash.replace(/^0x/, '');
    const command = `cs sign --key-id "${keyId}" --message "${hashForSigning}"`;

    try {
      const output = execSync(command, { encoding: 'utf-8' });
      const result = JSON.parse(output);

      return result.signature.startsWith('0x') ? result.signature : `0x${result.signature}`;
    } catch (error: any) {
      throw new Error(`EVM signing failed: ${error.message}`);
    }
  }

  /**
   * Execute a transaction on EVM chain
   * 
   * @param solanaPubkey Solana public key
   * @param to Target contract address
   * @param data Calldata
   * @param value ETH value to send
   * @param chainId Chain ID for the transaction
   * @returns Transaction hash
   */
  static async executeTransaction(
    solanaPubkey: string,
    to: string,
    data: string,
    value: bigint | string = '0',
    chainId?: number
  ): Promise<string> {
    if (!this.rpcUrl) {
      throw new Error('RPC URL not initialized');
    }

    // Get or provision wallet
    const wallet = await this.getOrProvisionWallet(solanaPubkey, chainId);
    const evmAddress = wallet.evmAddress;
    const keyId = wallet.keyId;

    console.log(`Using EVM address: ${evmAddress} for Solana user: ${solanaPubkey}`);

    // Create provider
    const provider = new ethers.JsonRpcProvider(this.rpcUrl);

    // Get nonce
    const nonce = await provider.getTransactionCount(evmAddress);

    // Get gas price
    const feeData = await provider.getFeeData();
    if (!feeData.gasPrice && !feeData.maxFeePerGas) {
      throw new Error('Unable to get gas price');
    }

    // Build transaction
    const tx: ethers.TransactionRequest = {
      to,
      data,
      value: typeof value === 'string' ? BigInt(value) : value,
      nonce,
    };

    // Set gas price
    if (feeData.maxFeePerGas) {
      tx.maxFeePerGas = feeData.maxFeePerGas;
      tx.maxPriorityFeePerGas = feeData.maxPriorityFeePerGas || feeData.maxFeePerGas;
    } else if (feeData.gasPrice) {
      tx.gasPrice = feeData.gasPrice;
    }

    // Estimate gas
    try {
      const gasEstimate = await provider.estimateGas(tx);
      tx.gasLimit = gasEstimate;
    } catch (error: any) {
      console.warn(`Gas estimation failed: ${error.message}, using default`);
      tx.gasLimit = 500000n; // Default gas limit
    }

    // Get chain ID
    const networkChainId = chainId || (await provider.getNetwork()).chainId;
    
    // Create unsigned transaction
    const unsignedTx = ethers.Transaction.from({
      ...tx,
      chainId: networkChainId,
    });

    // Get the transaction hash to sign (RLP-encoded transaction hash)
    const txHash = ethers.keccak256(unsignedTx.unsignedSerialized);
    console.log(`Transaction hash to sign: ${txHash}`);

    // Sign with CubeSigner (signs the transaction hash)
    const signature = this.signEVMTransaction(keyId, txHash);
    console.log(`Signature from CubeSigner: ${signature}`);

    // Parse signature using ethers Signature
    const sig = ethers.Signature.from(signature);
    
    // Calculate v for EIP-155: v = chainId * 2 + 35 + (recovery id)
    // Recovery id is typically 0 or 1 (sig.v - 27)
    const recoveryId = sig.v - 27;
    const v = BigInt(networkChainId) * 2n + 35n + BigInt(recoveryId);

    // Create signed transaction
    const signedTx = ethers.Transaction.from({
      ...tx,
      chainId: networkChainId,
      signature: { r: sig.r, s: sig.s, v },
    });

    // Send transaction
    const response = await provider.broadcastTransaction(signedTx);
    console.log(`Transaction broadcasted: ${response.hash}`);

    // Wait for confirmation
    const receipt = await response.wait();
    if (!receipt) {
      throw new Error('Transaction receipt not found');
    }

    return receipt.hash;
  }

  /**
   * Get executor address (returns the EVM address for a Solana user)
   */
  static async getExecutorAddress(solanaPubkey: string, chainId?: number): Promise<string> {
    const wallet = await this.getOrProvisionWallet(solanaPubkey, chainId);
    return wallet.evmAddress;
  }
}


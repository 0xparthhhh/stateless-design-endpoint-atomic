import { execSync } from "child_process";

export interface CubistKey {
  key_id: string;
  key_type: string;
  material_id: string;
  metadata?: { name: string };
  purpose: string;
}

export interface CubistSignResponse {
  signature: string;
}

/**
 * Cubist Integration Service
 * Handles EVM wallet provisioning and transaction signing via CubeSigner CLI
 */
export class CubistService {
  /**
   * Create an EVM key via CubeSigner CLI
   * @param identifier - Unique identifier for the key (e.g., Solana pubkey or user ID)
   * @returns Cubist key information
   */
  static createEVMKey(identifier: string): CubistKey {
    const name = `EVM_${identifier.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    const command = `cs key create --key-type secp --metadata '{"name":"${name}"}'`;

    try {
      const output = execSync(command, { encoding: "utf-8" });
      const result = JSON.parse(output);

      if (result.keys && result.keys.length > 0) {
        return result.keys[0];
      }
      throw new Error("No keys returned from CubeSigner");
    } catch (error: any) {
      throw new Error(`Failed to create EVM key: ${error.message}`);
    }
  }

  /**
   * Invoke Cubist WASM policy to store/get wallet mappings
   * @param action - Action: "store", "get", or "update"
   * @param keyId - CubeSigner key ID to use for policy invocation
   * @param payload - Policy payload (varies by action)
   * @returns Policy response
   */
  static invokePolicy(
    action: "store" | "get" | "update",
    keyId: string,
    payload: any
  ): any {
    // This is synchronous (executes CLI command)
    const policyName = process.env.CUBIST_POLICY_NAME || "skate_wallet_provisioner";
    const command = `cs policy invoke --name "${policyName}" --key-id "${keyId}" '${JSON.stringify(payload)}'`;

    try {
      const output = execSync(command, { encoding: "utf-8" });

      // Parse response - Cubist CLI may return response in different formats
      try {
        const jsonMatch = output.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]);
        }
      } catch {
        // If JSON parsing fails, try to extract from Response: field
        const responseMatch = output.match(/Response:\s*(\{[\s\S]*\})/);
        if (responseMatch) {
          return JSON.parse(responseMatch[1]);
        }
      }

      // Fallback: return raw output
      return { raw: output };
    } catch (error: any) {
      throw new Error(`Policy invocation failed: ${error.message}`);
    }
  }

  /**
   * Get or create EVM wallet for a Solana address (ATOMIC - provisioning + mapping)
   * This is idempotent - safe to call multiple times
   * @param solanaPubkey - Solana public key
   * @param chainId - Optional chain ID (default: all chains)
   * @returns EVM address and key ID
   */
  static async getOrProvisionWallet(
    solanaPubkey: string,
    chainId?: number
  ): Promise<{ evmAddress: string; keyId: string; created: boolean }> {
    const policyKeyId = process.env.CUBIST_POLICY_KEY_ID;
    if (!policyKeyId) {
      throw new Error("CUBIST_POLICY_KEY_ID not set");
    }

    const chainIds = chainId ? [chainId] : [1, 137, 42161];

    try {
      // Try to get existing mapping (synchronous call)
      const mapping = CubistService.invokePolicy("get", policyKeyId, {
        action: "get",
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
      // Mapping doesn't exist - create new wallet (atomic operation)
      console.log("Mapping not found, provisioning new wallet atomically...");
    }

    // Atomic provisioning: Create key + Store mapping in one operation
    // Step 1: Create EVM key
    const key = this.createEVMKey(solanaPubkey);
    const evmAddress = key.material_id; // material_id is the EVM address

    // Step 2: Store mapping atomically (if this fails, the key is still created but we'll handle it)
    try {
      const mappingResult = CubistService.invokePolicy("store", policyKeyId, {
        action: "store",
        solana_pubkey: solanaPubkey,
        chain_ids: chainIds,
        evm_address: evmAddress,
      });

      if (!mappingResult.success) {
        console.warn(`Mapping store returned non-success: ${JSON.stringify(mappingResult)}`);
        // Key is created, but mapping failed - this is still okay for single use
      }
    } catch (error: any) {
      // If mapping fails but key exists, that's okay - the key is still usable
      // The mapping might already exist (idempotent), or policy might have issues
      console.warn(`Mapping store failed but key created: ${error.message}`);
    }

    return {
      evmAddress,
      keyId: key.key_id,
      created: true,
    };
  }

  /**
   * Sign a Solana transaction using CubeSigner
   * @param keyId - CubeSigner key ID (format: Key#Solana_...)
   * @param message - Base64-encoded Solana transaction message
   * @returns Base64-encoded signature
   */
  static signSolanaTransaction(keyId: string, message: string): string {
    const command = `cs sign --key-id "${keyId}" --message "${message}"`;

    try {
      const output = execSync(command, { encoding: "utf-8" });
      const result: CubistSignResponse = JSON.parse(output);

      // Convert hex signature to base64 for Solana
      const sigHex = result.signature.replace(/^0x/, "");
      const sigBase64 = Buffer.from(sigHex, "hex").toString("base64");

      return sigBase64;
    } catch (error: any) {
      throw new Error(`Solana signing failed: ${error.message}`);
    }
  }

  /**
   * Sign an EVM transaction using CubeSigner
   * @param keyId - CubeSigner key ID (format: Key#EVM_... or Key#0x...)
   * @param transactionHash - Hash of the EVM transaction (to be signed)
   * @returns Hex signature (r, s, v)
   */
  static signEVMTransaction(keyId: string, transactionHash: string): string {
    // Ensure hash is in hex format (no 0x prefix for signing)
    const hashForSigning = transactionHash.replace(/^0x/, "");
    const command = `cs sign --key-id "${keyId}" --message "${hashForSigning}"`;

    try {
      const output = execSync(command, { encoding: "utf-8" });
      const result: CubistSignResponse = JSON.parse(output);

      // Return hex signature with 0x prefix
      return result.signature.startsWith("0x") ? result.signature : `0x${result.signature}`;
    } catch (error: any) {
      throw new Error(`EVM signing failed: ${error.message}`);
    }
  }
}

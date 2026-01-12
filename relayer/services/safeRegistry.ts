import { ethers } from 'ethers';
import { createSafeClient, type SafeClient } from '@safe-global/sdk-starter-kit';
import { createWalletClient, createPublicClient, http, type Address } from 'viem';
import { base } from 'viem/chains';
// Note: CHAIN_ID should be imported from the main project or defined here
const CHAIN_ID = 8453; // Base mainnet

import { solanaAddressToBytes32 } from '../src/utils/solana';

/**
 * Safe Registry ABI for the registry contract
 */
const SAFE_REGISTRY_ABI = [
  'function registerSafe(bytes32 solanaAddress, address safeAddress)',
  'function getSafeAddress(bytes32 solanaAddress) view returns (address)',
  'function getSolanaAddress(address safeAddress) view returns (bytes32)',
  'function executor() view returns (address)',
  'function updateExecutor(address newExecutor)',
  'event SafeRegistered(bytes32 indexed solanaAddress, address indexed safeAddress, address indexed executor)',
] as const;

/**
 * Service for managing Safe wallet registry and deterministic address derivation
 */
export class SafeRegistryService {
  private static registryAddress: string | null = null;
  private static executorPrivateKey: string | null = null;

  /**
   * Initialize the registry service with contract address and executor key
   */
  static initialize(registryAddress: string, executorPrivateKey?: string): void {
    this.registryAddress = registryAddress;
    if (executorPrivateKey) {
      this.executorPrivateKey = executorPrivateKey;
    }
  }

  /**
   * Get the registry contract address
   */
  static getRegistryAddress(): string | null {
    return this.registryAddress;
  }

  /**
   * Derive a deterministic Safe wallet address for a Solana user
   * Uses a simple deterministic address based on Solana address and executor
   * 
   * @param solanaAddress The Solana user's address (base58 string)
   * @param executorAddress The executor address that will own the Safe
   * @returns The predicted Safe wallet address
   */
  static async deriveSafeAddress(
    solanaAddress: string,
    executorAddress: string
  ): Promise<string> {
    // Use a simple deterministic address calculation
    // This creates a deterministic address based on Solana address + executor
    // For production, you might want to use Safe's actual factory CREATE2 logic
    return this.calculateDeterministicAddress(solanaAddress, executorAddress);
  }

  /**
   * Calculate a deterministic address for a Solana user's Safe wallet
   * Uses keccak256 hash of Solana address + executor address
   * This ensures the same Solana address always gets the same Safe address
   */
  private static calculateDeterministicAddress(
    solanaAddress: string,
    executorAddress: string
  ): string {
    // Convert Solana address to bytes32
    const solanaBytes32 = solanaAddressToBytes32(solanaAddress);
    
    // Create deterministic hash from Solana address and executor
    // This creates a deterministic address that will be the same for the same inputs
    const hash = ethers.keccak256(
      ethers.solidityPacked(
        ['string', 'bytes32', 'address', 'uint256'],
        ['solana-safe-v1', solanaBytes32, executorAddress, 1] // 1 = threshold
      )
    );

    // Use first 20 bytes of hash as address (last 20 bytes of 32-byte hash)
    // This gives us a deterministic address
    const address = ethers.getAddress('0x' + hash.slice(-40));

    return address;
  }

  /**
   * Get Safe address for a Solana user from the registry
   */
  static async getSafeAddressForSolanaUser(
    solanaAddress: string,
    provider: ethers.Provider
  ): Promise<string | null> {
    if (!this.registryAddress) {
      throw new Error('Registry not initialized');
    }

    const registry = new ethers.Contract(
      this.registryAddress,
      SAFE_REGISTRY_ABI,
      provider
    );

    const solanaBytes32 = solanaAddressToBytes32(solanaAddress);
    const safeAddress = await registry.getSafeAddress(solanaBytes32);

    if (safeAddress === ethers.ZeroAddress) {
      return null;
    }

    return safeAddress;
  }

  /**
   * Get Solana address for a Safe wallet from the registry
   */
  static async getSolanaAddressForSafe(
    safeAddress: string,
    provider: ethers.Provider
  ): Promise<string | null> {
    if (!this.registryAddress) {
      throw new Error('Registry not initialized');
    }

    const registry = new ethers.Contract(
      this.registryAddress,
      SAFE_REGISTRY_ABI,
      provider
    );

    const solanaBytes32 = await registry.getSolanaAddress(safeAddress);

    if (solanaBytes32 === ethers.ZeroHash) {
      return null;
    }

    // Convert bytes32 back to base58 Solana address
    // For now, we'll just return the hex string - the caller can convert if needed
    return ethers.hexlify(solanaBytes32);
  }

  /**
   * Register a Safe wallet for a Solana user in the registry
   * Only callable by the executor
   */
  static async registerSafe(
    solanaAddress: string,
    safeAddress: string,
    executorSigner: ethers.Signer
  ): Promise<ethers.ContractTransactionResponse> {
    if (!this.registryAddress) {
      throw new Error('Registry not initialized');
    }

    const registry = new ethers.Contract(
      this.registryAddress,
      SAFE_REGISTRY_ABI,
      executorSigner
    );

    const solanaBytes32 = solanaAddressToBytes32(solanaAddress);
    return await registry.registerSafe(solanaBytes32, safeAddress);
  }
}


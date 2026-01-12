import { ethers } from 'ethers';
import bs58 from 'bs58';

/**
 * Convert a Solana public key (base58 string) to bytes32 format for Ethereum
 * @param solanaAddress Solana address in base58 format
 * @returns bytes32 representation (first 32 bytes of the decoded address)
 */
export function solanaAddressToBytes32(solanaAddress: string): string {
  try {
    // Decode base58 Solana address to bytes
    const decoded = bs58.decode(solanaAddress);
    
    // Solana addresses are 32 bytes, but we need to pad/truncate to 32 bytes for bytes32
    // If decoded is less than 32 bytes, pad with zeros
    // If decoded is more than 32 bytes, take first 32 bytes
    const bytes32 = new Uint8Array(32);
    const length = Math.min(decoded.length, 32);
    bytes32.set(decoded.slice(0, length), 0);
    
    // Convert to hex string with 0x prefix
    return ethers.hexlify(bytes32);
  } catch (error) {
    throw new Error(`Invalid Solana address: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Convert bytes32 back to a Solana address (base58)
 * Note: This may not perfectly reconstruct the original if padding was added
 * @param bytes32Address bytes32 representation of Solana address
 * @returns Solana address in base58 format (best effort)
 */
export function bytes32ToSolanaAddress(bytes32Address: string): string {
  try {
    // Remove 0x prefix and convert to bytes
    const hex = bytes32Address.startsWith('0x') ? bytes32Address.slice(2) : bytes32Address;
    const bytes = ethers.getBytes('0x' + hex);
    
    // Remove trailing zeros (padding)
    let trimmed = bytes;
    while (trimmed.length > 0 && trimmed[trimmed.length - 1] === 0) {
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
    
    // Encode to base58
    return bs58.encode(trimmed);
  } catch (error) {
    throw new Error(`Invalid bytes32 address: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Validate if a string is a valid Solana address format
 * @param address Address to validate
 * @returns true if valid Solana address format
 */
export function isValidSolanaAddress(address: string): boolean {
  try {
    const decoded = bs58.decode(address);
    // Solana addresses are typically 32 bytes
    return decoded.length === 32;
  } catch {
    return false;
  }
}


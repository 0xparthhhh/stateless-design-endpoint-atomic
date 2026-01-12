/**
 * Token Configuration
 * Defines token addresses for different chains
 * Easy to swap tokens/chains in the future
 */

import { ChainConfigManager } from "./chains";

/**
 * Token addresses for different chains
 */
export const TOKEN_ADDRESSES: Record<string, Record<string, string>> = {
  arbitrum_mainnet: {
    USDT: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    sUSDAI: "0x0A1a1A107E45b7Ced86833863f482BC5f4ed82EF",
    USDC: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  },
  arbitrum_sepolia: {
    USDT: "0x0x0000000000000000000000000000000000000000", // Placeholder
    sUSDAI: "0x0000000000000000000000000000000000000000", // Placeholder
    USDC: "0x0000000000000000000000000000000000000000", // Placeholder
  },
  base_mainnet: {
    USDT: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
    USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  },
  ethereum_mainnet: {
    USDT: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    USDC: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  },
  polygon_mainnet: {
    USDT: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
    USDC: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
  },
};

/**
 * Token Configuration Manager
 */
export class TokenConfigManager {
  /**
   * Get token address for current destination chain
   */
  static getTokenAddress(tokenSymbol: string): string {
    const destinationChain = ChainConfigManager.getDestinationChain();
    const chainTokens = TOKEN_ADDRESSES[destinationChain.id];
    if (!chainTokens) {
      throw new Error(`Token addresses not configured for chain: ${destinationChain.id}`);
    }
    const address = chainTokens[tokenSymbol];
    if (!address) {
      throw new Error(`Token ${tokenSymbol} not found on chain: ${destinationChain.id}`);
    }
    return address;
  }

  /**
   * Get token address for a specific chain
   */
  static getTokenAddressForChain(chainId: string, tokenSymbol: string): string {
    const chainTokens = TOKEN_ADDRESSES[chainId];
    if (!chainTokens) {
      throw new Error(`Token addresses not configured for chain: ${chainId}`);
    }
    const address = chainTokens[tokenSymbol];
    if (!address) {
      throw new Error(`Token ${tokenSymbol} not found on chain: ${chainId}`);
    }
    return address;
  }

  /**
   * Set token address for a chain
   */
  static setTokenAddress(chainId: string, tokenSymbol: string, address: string): void {
    if (!TOKEN_ADDRESSES[chainId]) {
      TOKEN_ADDRESSES[chainId] = {};
    }
    TOKEN_ADDRESSES[chainId][tokenSymbol] = address;
  }
}





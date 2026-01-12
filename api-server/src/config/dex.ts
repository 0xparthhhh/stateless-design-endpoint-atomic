/**
 * DEX Configuration
 * Defines DEX router addresses and API endpoints for different chains
 * Easy to swap DEX/chains in the future
 */

import { ChainConfigManager } from "./chains";

/**
 * Pendle Router addresses for different chains
 */
export const PENDLE_ROUTERS: Record<string, string> = {
  arbitrum_mainnet: process.env.PENDLE_ROUTER_ARBITRUM || "0x0000000001E4ef00d069e71d6bA041b0A16F7eA0",
  arbitrum_sepolia: "0x0000000000000000000000000000000000000000", // Placeholder
  base_mainnet: process.env.PENDLE_ROUTER_BASE || "0x0000000001E4ef00d069e71d6bA041b0A16F7eA0",
  ethereum_mainnet: process.env.PENDLE_ROUTER_ETHEREUM || "0x0000000001E4ef00d069e71d6bA041b0A16F7eA0",
  polygon_mainnet: process.env.PENDLE_ROUTER_POLYGON || "0x0000000001E4ef00d069e71d6bA041b0A16F7eA0",
};

/**
 * 0x API endpoints for different chains
 */
export const ZEROX_API_ENDPOINTS: Record<string, string> = {
  arbitrum_mainnet: process.env.ZEROX_API_BASE_ARBITRUM || "https://arbitrum.api.0x.org",
  arbitrum_sepolia: process.env.ZEROX_API_BASE_ARBITRUM_SEPOLIA || "https://arbitrum-sepolia.api.0x.org",
  base_mainnet: process.env.ZEROX_API_BASE_BASE || "https://base.api.0x.org",
  ethereum_mainnet: process.env.ZEROX_API_BASE_ETHEREUM || "https://api.0x.org",
  polygon_mainnet: process.env.ZEROX_API_BASE_POLYGON || "https://polygon.api.0x.org",
};

/**
 * DEX Configuration Manager
 */
export class DEXConfigManager {
  /**
   * Get Pendle router address for current destination chain
   */
  static getPendleRouter(): string {
    const destinationChain = ChainConfigManager.getDestinationChain();
    const router = PENDLE_ROUTERS[destinationChain.id];
    if (!router || router === "0x0000000000000000000000000000000000000000") {
      throw new Error(`Pendle router not configured for chain: ${destinationChain.id}`);
    }
    return router;
  }

  /**
   * Get 0x API endpoint for current destination chain
   */
  static getZeroXAPIEndpoint(): string {
    const destinationChain = ChainConfigManager.getDestinationChain();
    const endpoint = ZEROX_API_ENDPOINTS[destinationChain.id];
    if (!endpoint) {
      throw new Error(`0x API endpoint not configured for chain: ${destinationChain.id}`);
    }
    return endpoint;
  }

  /**
   * Get Pendle router for a specific chain
   */
  static getPendleRouterForChain(chainId: string): string {
    const router = PENDLE_ROUTERS[chainId];
    if (!router || router === "0x0000000000000000000000000000000000000000") {
      throw new Error(`Pendle router not configured for chain: ${chainId}`);
    }
    return router;
  }

  /**
   * Get 0x API endpoint for a specific chain
   */
  static getZeroXAPIEndpointForChain(chainId: string): string {
    const endpoint = ZEROX_API_ENDPOINTS[chainId];
    if (!endpoint) {
      throw new Error(`0x API endpoint not configured for chain: ${chainId}`);
    }
    return endpoint;
  }
}





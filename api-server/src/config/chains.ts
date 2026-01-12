/**
 * Chain Configuration
 * Defines source and destination chains for the flow
 * Easy to swap chains in the future
 */

export enum ChainType {
  SOLANA = "solana",
  EVM = "evm",
}

export interface ChainConfig {
  id: string;
  name: string;
  type: ChainType;
  rpcUrl: string;
  chainId?: number; // For EVM chains
  explorerUrl?: string;
}

/**
 * Supported Chains Configuration
 */
export const SUPPORTED_CHAINS: Record<string, ChainConfig> = {
  // Source Chain (where Action Box is deployed)
  solana_mainnet: {
    id: "solana_mainnet",
    name: "Solana Mainnet",
    type: ChainType.SOLANA,
    rpcUrl: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    explorerUrl: "https://solscan.io",
  },
  solana_devnet: {
    id: "solana_devnet",
    name: "Solana Devnet",
    type: ChainType.SOLANA,
    rpcUrl: process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com",
    explorerUrl: "https://solscan.io?cluster=devnet",
  },

  // Destination Chains (where EVM transactions execute)
  arbitrum_mainnet: {
    id: "arbitrum_mainnet",
    name: "Arbitrum One",
    type: ChainType.EVM,
    rpcUrl: process.env.ARBITRUM_RPC_URL || "https://arb1.arbitrum.io/rpc",
    chainId: 42161,
    explorerUrl: "https://arbiscan.io",
  },
  arbitrum_sepolia: {
    id: "arbitrum_sepolia",
    name: "Arbitrum Sepolia",
    type: ChainType.EVM,
    rpcUrl: process.env.ARBITRUM_SEPOLIA_RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc",
    chainId: 421614,
    explorerUrl: "https://sepolia.arbiscan.io",
  },
  base_mainnet: {
    id: "base_mainnet",
    name: "Base Mainnet",
    type: ChainType.EVM,
    rpcUrl: process.env.BASE_RPC_URL || "https://mainnet.base.org",
    chainId: 8453,
    explorerUrl: "https://basescan.org",
  },
  ethereum_mainnet: {
    id: "ethereum_mainnet",
    name: "Ethereum Mainnet",
    type: ChainType.EVM,
    rpcUrl: process.env.ETHEREUM_RPC_URL || "https://eth.llamarpc.com",
    chainId: 1,
    explorerUrl: "https://etherscan.io",
  },
  polygon_mainnet: {
    id: "polygon_mainnet",
    name: "Polygon Mainnet",
    type: ChainType.EVM,
    rpcUrl: process.env.POLYGON_RPC_URL || "https://polygon.llamarpc.com",
    chainId: 137,
    explorerUrl: "https://polygonscan.com",
  },
};

/**
 * Chain Configuration Manager
 * Manages source and destination chain settings
 */
export class ChainConfigManager {
  private static sourceChain: ChainConfig = SUPPORTED_CHAINS[
    process.env.SOURCE_CHAIN || "solana_mainnet"
  ] || SUPPORTED_CHAINS.solana_mainnet;

  private static destinationChain: ChainConfig = SUPPORTED_CHAINS[
    process.env.DESTINATION_CHAIN || "arbitrum_mainnet"
  ] || SUPPORTED_CHAINS.arbitrum_mainnet;

  /**
   * Get source chain configuration
   * Source chain is where the Action Box is deployed (currently Solana)
   */
  static getSourceChain(): ChainConfig {
    return this.sourceChain;
  }

  /**
   * Set source chain
   */
  static setSourceChain(chainId: string): void {
    const chain = SUPPORTED_CHAINS[chainId];
    if (!chain) {
      throw new Error(`Unsupported source chain: ${chainId}`);
    }
    if (chain.type !== ChainType.SOLANA) {
      throw new Error(`Source chain must be Solana, got: ${chain.type}`);
    }
    this.sourceChain = chain;
  }

  /**
   * Get destination chain configuration
   * Destination chain is where EVM transactions execute (currently Arbitrum)
   */
  static getDestinationChain(): ChainConfig {
    return this.destinationChain;
  }

  /**
   * Set destination chain
   */
  static setDestinationChain(chainId: string): void {
    const chain = SUPPORTED_CHAINS[chainId];
    if (!chain) {
      throw new Error(`Unsupported destination chain: ${chainId}`);
    }
    if (chain.type !== ChainType.EVM) {
      throw new Error(`Destination chain must be EVM, got: ${chain.type}`);
    }
    if (!chain.chainId) {
      throw new Error(`Destination chain must have chainId`);
    }
    this.destinationChain = chain;
  }

  /**
   * Get chain by ID
   */
  static getChain(chainId: string): ChainConfig {
    const chain = SUPPORTED_CHAINS[chainId];
    if (!chain) {
      throw new Error(`Unsupported chain: ${chainId}`);
    }
    return chain;
  }

  /**
   * List all supported chains
   */
  static getSupportedChains(): ChainConfig[] {
    return Object.values(SUPPORTED_CHAINS);
  }

  /**
   * Get supported source chains (Solana only)
   */
  static getSupportedSourceChains(): ChainConfig[] {
    return Object.values(SUPPORTED_CHAINS).filter(
      (chain) => chain.type === ChainType.SOLANA
    );
  }

  /**
   * Get supported destination chains (EVM only)
   */
  static getSupportedDestinationChains(): ChainConfig[] {
    return Object.values(SUPPORTED_CHAINS).filter(
      (chain) => chain.type === ChainType.EVM && chain.chainId !== undefined
    );
  }
}





/**
 * Configuration for the relayer service
 */
export interface RelayerConfig {
  // Solana configuration
  solanaRpcUrl: string;
  solanaWebSocketUrl?: string; // WebSocket URL for Geyser subscriptions (optional, defaults to wss:// endpoint derived from RPC URL)
  actionBoxProgramId: string;
  
  // EVM chain configuration
  evmRpcUrl: string;
  chainId?: number; // Chain ID for EVM transactions (optional, will be detected from RPC)
  
  // Cubist configuration
  cubistPolicyKeyId?: string;
  cubistPolicyName?: string;
  
  // Listener configuration
  useGeyser: boolean; // Use Geyser WebSocket subscriptions (true) or polling (false)
  pollIntervalMs?: number;
  startBlock?: number | 'latest';
}

/**
 * Load configuration from environment variables
 */
export function loadConfig(): RelayerConfig {

  // Derive WebSocket URL from RPC URL if not provided
  const solanaRpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  
  // For WebSocket URL, try multiple approaches:
  // 1. Explicit SOLANA_WEBSOCKET_URL
  // 2. Derive from RPC URL (https -> wss, http -> ws)
  // 3. For common providers, use their WebSocket endpoints
  let solanaWebSocketUrl = process.env.SOLANA_WEBSOCKET_URL;
  
  if (!solanaWebSocketUrl) {
    // Try to derive from RPC URL
    if (solanaRpcUrl.startsWith('https://')) {
      solanaWebSocketUrl = solanaRpcUrl.replace('https://', 'wss://');
    } else if (solanaRpcUrl.startsWith('http://')) {
      solanaWebSocketUrl = solanaRpcUrl.replace('http://', 'ws://');
    }
    
    // Handle common RPC provider patterns
    if (solanaRpcUrl.includes('helius') || solanaRpcUrl.includes('quicknode') || solanaRpcUrl.includes('alchemy')) {
      // These providers typically use the same endpoint for WebSocket
      // Keep the derived URL
    } else if (solanaRpcUrl.includes('mainnet-beta')) {
      // Mainnet public endpoint
      solanaWebSocketUrl = 'wss://api.mainnet-beta.solana.com';
    } else if (solanaRpcUrl.includes('devnet')) {
      // Devnet public endpoint
      solanaWebSocketUrl = 'wss://api.devnet.solana.com';
    } else if (solanaRpcUrl.includes('testnet')) {
      // Testnet public endpoint
      solanaWebSocketUrl = 'wss://api.testnet.solana.com';
    }
  }

  const evmRpcUrl = process.env.EVM_RPC_URL || process.env.BASE_RPC || process.env.ARBITRUM_RPC_URL || 'https://mainnet.base.org';
  const chainId = process.env.CHAIN_ID ? parseInt(process.env.CHAIN_ID, 10) : undefined;

  const config: RelayerConfig = {
    solanaRpcUrl,
    solanaWebSocketUrl,
    actionBoxProgramId: process.env.ACTION_BOX_PROGRAM_ID || 'GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y',
    evmRpcUrl,
    chainId,
    cubistPolicyKeyId: process.env.CUBIST_POLICY_KEY_ID,
    cubistPolicyName: process.env.CUBIST_POLICY_NAME || 'skate_wallet_provisioner',
    useGeyser: process.env.USE_GEYSER !== 'false', // Default to true (use Geyser)
    pollIntervalMs: parseInt(process.env.POLL_INTERVAL_MS || '15000', 10),
    startBlock: process.env.START_BLOCK === 'latest' 
      ? 'latest' 
      : process.env.START_BLOCK 
        ? parseInt(process.env.START_BLOCK, 10) 
        : undefined,
  };

  return config;
}


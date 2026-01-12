# Relayer Migration to Cubist

## Summary

The relayer has been migrated from Safe wallets to Cubist for EVM transaction execution. The relayer now uses Cubist's deterministic wallet provisioning system instead of Safe wallets.

## Changes Made

### 1. Removed Dependencies
- ❌ `SafeExecutorService` - No longer needed
- ❌ `SafeRegistryService` - No longer needed
- ❌ `REGISTRY_ADDRESS` environment variable - No longer required
- ❌ `PRIVATE_KEY` (executor private key) - No longer required
- ❌ `SAFE_API_KEY` - No longer required

### 2. Added Cubist Integration
- ✅ `CubistExecutorService` - New service for Cubist-based execution
- ✅ Uses Cubist policy for wallet provisioning
- ✅ Uses CubeSigner CLI for transaction signing
- ✅ Deterministic EVM addresses per Solana pubkey

### 3. Updated Configuration

**Old Configuration:**
```bash
REGISTRY_ADDRESS=0x...
PRIVATE_KEY=0x...
SAFE_API_KEY=...
BASE_RPC=https://mainnet.base.org
```

**New Configuration:**
```bash
# Cubist Configuration (optional, can use defaults)
CUBIST_POLICY_KEY_ID=Key#0x...
CUBIST_POLICY_NAME=skate_wallet_provisioner

# EVM Chain Configuration
EVM_RPC_URL=https://mainnet.base.org  # or BASE_RPC, ARBITRUM_RPC_URL
CHAIN_ID=8453  # Optional, will be detected from RPC
```

### 4. Updated Services

#### ActionProcessor
- Now uses `CubistExecutorService` instead of `SafeExecutorService`
- Removed registry checks
- Returns `evmAddress` instead of `safeAddress`

#### ActionExecutors
- All execution methods now use `CubistExecutorService.executeTransaction()`
- Removed Safe-specific logic
- Added `chainId` parameter support

#### CubistExecutorService (New)
- Handles wallet provisioning via Cubist policy
- Signs transactions using CubeSigner CLI
- Executes transactions directly on EVM chains
- No Safe wallet deployment needed

## How It Works

1. **Action Detected**: Relayer detects `ActionCreated` event on Solana
2. **Wallet Provisioning**: Uses `CubistExecutorService.getOrProvisionWallet()` to get EVM address
   - Calls Cubist policy to get existing mapping
   - If not found, creates new EVM key via CubeSigner CLI
   - Stores mapping in Cubist KV store
3. **Transaction Signing**: Signs transaction hash with CubeSigner CLI
4. **Execution**: Broadcasts signed transaction to EVM network

## Environment Variables

### Required
- `SOLANA_RPC_URL` - Solana RPC endpoint
- `ACTION_BOX_PROGRAM_ID` - Action Box program ID
- `EVM_RPC_URL` (or `BASE_RPC` or `ARBITRUM_RPC_URL`) - EVM chain RPC endpoint

### Optional
- `CUBIST_POLICY_KEY_ID` - Cubist policy key ID (defaults to env var)
- `CUBIST_POLICY_NAME` - Policy name (default: `skate_wallet_provisioner`)
- `CHAIN_ID` - EVM chain ID (auto-detected if not provided)
- `USE_GEYSER` - Use Geyser WebSocket (default: true)
- `POLL_INTERVAL_MS` - Polling interval (default: 15000)
- `START_BLOCK` - Start block or 'latest' (default: latest)

## Benefits

1. **Simpler Architecture**: No Safe wallet deployment or registry management
2. **Deterministic Addresses**: Same Solana pubkey → same EVM address (via Cubist)
3. **No Executor Key**: No need to manage executor private key
4. **Direct Execution**: Transactions execute directly, no Safe proxy layer
5. **Multi-Chain Support**: Same system works across all EVM chains

## Migration Notes

- The relayer now requires CubeSigner CLI to be installed and authenticated
- Cubist policy must be deployed and accessible
- EVM addresses are deterministic based on Solana pubkey (via Cubist KV store)
- No migration needed for existing actions - they will use new Cubist-based execution

## Testing

To test the relayer:

```bash
cd relayer

# Set environment variables
export SOLANA_RPC_URL=https://api.devnet.solana.com
export ACTION_BOX_PROGRAM_ID=GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y
export EVM_RPC_URL=https://sepolia.base.org
export CUBIST_POLICY_KEY_ID=Key#0x...
export PATH="/path/to/cubesigner-osx-aarch64:$PATH"

# Run relayer
yarn start
```

## Troubleshooting

### CubeSigner CLI Not Found
- Ensure `cs` is in PATH or set PATH when running
- Verify CubeSigner CLI is installed and authenticated

### Policy Invocation Fails
- Check `CUBIST_POLICY_KEY_ID` is set correctly
- Verify policy name matches deployed policy
- Ensure policy key has permissions to invoke policy

### Transaction Signing Fails
- Verify EVM key exists for Solana pubkey
- Check CubeSigner CLI is authenticated
- Ensure key has proper permissions


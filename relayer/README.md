# Relayer Service

The Relayer Service monitors Solana for `ActionCreated` events from the Action Box program and automatically relays them through Smart Contract Wallets (SCW) on Base.

## Features

- ✅ **Geyser Integration**: Real-time event detection using WebSocket subscriptions (default)
- ✅ **Polling Fallback**: Automatically falls back to polling if WebSocket fails
- ✅ **Automatic Reconnection**: Handles connection failures with exponential backoff
- ✅ **SCW Management**: Automatically creates and manages Smart Contract Wallets
- ✅ **Action Processing**: Decodes and executes actions using the Action Standard Format

## Architecture

```
Solana Action Box → ActionCreated Event → Relayer → SCW on Base → EVM Transaction
```

1. User creates an action on Solana Action Box
2. Relayer detects `ActionCreated` event via Geyser WebSocket subscriptions
3. Relayer creates/gets SCW for the Solana user
4. Relayer registers SCW in SafeRegistry (if needed)
5. Relayer decodes action calldata and executes through SCW

## Setup

### Prerequisites

- Node.js 18+
- Yarn or npm
- Environment variables configured (see below)

### Installation

```bash
cd relayer
yarn install
# or
npm install
```

### Environment Variables

Create a `.env` file in the project root with the following variables:

```bash
# Solana Configuration
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
SOLANA_WEBSOCKET_URL=wss://api.mainnet-beta.solana.com  # Optional, auto-derived if not provided
ACTION_BOX_PROGRAM_ID=GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y

# Base/EVM Configuration
BASE_RPC=https://mainnet.base.org
REGISTRY_ADDRESS=0x...  # SafeRegistry contract address

# Executor Configuration
PRIVATE_KEY=0x...  # Private key for the executor (manages SCWs)
SAFE_API_KEY=...  # Optional: Safe API key for transaction service

# Listener Configuration
USE_GEYSER=true  # Use Geyser WebSocket subscriptions (default: true)
POLL_INTERVAL_MS=15000  # Polling interval if Geyser fails (default: 15000ms)
START_BLOCK=latest  # Start from latest block or specific slot number

# Optional: Gas Configuration
SAFE_FORCE_GAS_LIMIT=100000  # Force gas limit for Safe transactions
```

### Running

```bash
# Development (with watch mode)
yarn dev

# Production
yarn start

# Build TypeScript
yarn build
```

## How It Works

### Geyser Listener (Default)

The Geyser listener uses WebSocket subscriptions for real-time event detection:

1. **Program Account Changes**: Subscribes to changes in accounts owned by the Action Box program
2. **Action Counter Changes**: Subscribes to the action counter PDA for additional coverage
3. **Event Parsing**: Uses Anchor's event parser to extract `ActionCreated` events
4. **Automatic Reconnection**: Handles connection failures with exponential backoff

### Polling Listener (Fallback)

If WebSocket subscriptions fail, the service automatically falls back to polling:

- Polls recent transactions every 15 seconds (configurable)
- Checks transactions from the last 10 minutes
- Processes new `ActionCreated` events

### Action Processing

When an `ActionCreated` event is detected:

1. **IPFS Fetch**: If calldata is stored on IPFS, fetch it
2. **SCW Creation**: Get or create SCW for the Solana user
3. **Registry Check**: Verify SCW is registered in SafeRegistry
4. **Action Decode**: Decode calldata using Action Standard Format
5. **Execution**: Execute action through SCW on Base

## Configuration

### Using Geyser (Recommended)

Set `USE_GEYSER=true` (default) to use WebSocket subscriptions:

```bash
USE_GEYSER=true
SOLANA_WEBSOCKET_URL=wss://api.mainnet-beta.solana.com
```

### Using Polling

Set `USE_GEYSER=false` to use polling:

```bash
USE_GEYSER=false
POLL_INTERVAL_MS=15000
```

### WebSocket URL

The WebSocket URL is automatically derived from the RPC URL if not provided:
- `https://` → `wss://`
- `http://` → `ws://`

For common providers (Helius, QuickNode, Alchemy), the same endpoint typically works for WebSocket.

## Monitoring

The service logs important events:

- `🔔 New ActionCreated event(s) detected!` - New action detected
- `✅ Action processed successfully` - Action executed successfully
- `❌ Error processing action` - Error occurred (logged but doesn't stop service)
- `🔄 Reconnecting...` - WebSocket reconnection attempt

## Troubleshooting

### WebSocket Connection Fails

If WebSocket subscriptions fail, the service automatically falls back to polling. Check:

1. **WebSocket URL**: Ensure `SOLANA_WEBSOCKET_URL` is correct
2. **RPC Provider**: Some providers require authentication for WebSocket
3. **Network**: Check firewall/proxy settings

### No Events Detected

1. **Program ID**: Verify `ACTION_BOX_PROGRAM_ID` is correct
2. **Network**: Ensure you're connected to the correct network (mainnet/devnet)
3. **Logs**: Check service logs for connection errors

### Actions Not Processing

1. **Registry Address**: Verify `REGISTRY_ADDRESS` is correct
2. **Private Key**: Ensure `PRIVATE_KEY` has sufficient funds for gas
3. **Base RPC**: Check `BASE_RPC` is accessible

## Development

### Project Structure

```
relayer/
├── src/
│   ├── index.ts              # Main entry point
│   ├── config/
│   │   └── config.ts         # Configuration loader
│   ├── services/
│   │   ├── solanaGeyserListener.ts  # Geyser WebSocket listener
│   │   ├── solanaListener.ts        # Polling listener
│   │   ├── actionProcessor.ts       # Action processing logic
│   │   └── actionExecutors.ts       # Action execution handlers
│   ├── types/
│   │   └── actionStandard.ts  # Action Standard Format types
│   └── utils/                # Utility functions
├── services/
│   ├── safeExecutor.ts       # Safe/SCW executor service
│   └── safeRegistry.ts      # SafeRegistry service
└── resources/
    └── action_box.json       # Action Box IDL
```

## License

MIT


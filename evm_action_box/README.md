# EVM Action Box - Arbitrum → Solana Flow

End-to-end flow where Arbitrum users create Jupiter swap actions (Solana calldata), store them in Arbitrum Action Box, and relayer executes on Solana.

## Flow Overview

```
Arbitrum User → Jupiter Swap (Solana) → IPFS → Arbitrum Action Box → Event Listener → Solana Execution
```

## Core Scripts

### 1. `user-create-solana-action.ts`
User flow: Creates Solana swap action from Arbitrum
- Gets Jupiter swap quote for Solana
- Encodes Solana calldata
- Uploads to IPFS
- Creates permit/signature
- Stores in Arbitrum Action Box

**Usage:** `yarn user:create-solana`

### 2. `arbitrum-event-listener.ts`
Relayer service: Listens for ActionCreated events
- Monitors Arbitrum Action Box for events
- Fetches IPFS data
- Decodes Action Standard Format
- Prepares for Solana execution

**Usage:** `yarn listen:arb`

### 3. `solana-tx-executor.ts`
Executes Solana transactions
- Gets Solana wallet from EVM→Solana mapping
- Executes transaction from calldata
- Submits to Solana network

**Usage:** `yarn execute:solana`

### 4. `e2e-arb-to-sol.ts`
Complete end-to-end flow
- Orchestrates all steps
- Tests complete flow

**Usage:** `yarn e2e:arb-sol`

## Helper Scripts

- `create-arbitrum-wallet.ts` - Create Arbitrum wallet
- `jupiter-solana-lend.ts` - Get Jupiter Lend quotes for Solana
- `create-arbitrum-action.ts` - Encode and upload to IPFS

## Contract

- `ActionBoxArbitrum.sol` - Action Box contract on Arbitrum with permit support

## Utilities

- `utils/action-encoder.ts` - Encode/decode Action Standard Format
- `utils/ipfs.ts` - IPFS upload/fetch utilities

## Environment Variables

```env
ARBITRUM_PRIVATE_KEY=0x...
ARBITRUM_ACTION_BOX_ADDRESS=0x...
ARBITRUM_MAINNET_RPC=https://arb1.arbitrum.io/rpc
SOLANA_USER_PUBLIC_KEY=...
SOLANA_RPC=https://api.devnet.solana.com
EVM_TO_SOLANA_MAPPING_PATH=./wallet-mapping.json
PINATA_JWT=...
```

## Setup

1. Install dependencies:
```bash
yarn install
```

2. Compile contract:
```bash
npx hardhat compile
```

3. Configure `.env` file

4. Run end-to-end flow:
```bash
yarn e2e:arb-sol
```

## File Structure

```
evm_action_box/
├── contracts/
│   └── ActionBoxArbitrum.sol    # Action Box contract
├── scripts/
│   ├── user-create-solana-action.ts    # User creates action
│   ├── arbitrum-event-listener.ts      # Event listener
│   ├── solana-tx-executor.ts           # Solana executor
│   ├── e2e-arb-to-sol.ts               # E2E flow
│   ├── create-arbitrum-wallet.ts       # Wallet creation
│   ├── jupiter-solana-lend.ts          # Jupiter Lend integration
│   ├── create-arbitrum-action.ts       # Action creation
│   └── utils/
│       ├── action-encoder.ts           # Action encoding
│       └── ipfs.ts                     # IPFS utilities
├── config/
│   └── constants.ts                    # Configuration
└── README.md
```

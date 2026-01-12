# Solana → Pendle API Server (Next.js)

REST API for end-to-end Solana → Pendle flow with Cubist integration.

## Architecture

### Flow Diagram

```
Frontend Request:
{
  "solanaPubkey": "...",
  "amountIn": "1000000",
  "market": "0x...",
  "slippageBps": 50
}
    ↓
POST /api/pendle/prepare-swap (ATOMIC - Single API Call)
    ├─ Step 1: Get/Provision EVM Wallet (creates mapping if needed)
    ├─ Step 2: Build Swap Calldata (0x + Pendle)
    ├─ Step 3: Upload to IPFS
    └─ Step 4: Build Solana Action Box Instruction
    ↓
Returns: Serialized Solana instruction
    ↓
Frontend: Build transaction, sign with user wallet, submit
```

## API Endpoints

### `POST /api/pendle/prepare-swap` (Primary Endpoint)
**ATOMIC: Prepare complete USDT → PT swap - returns Solana instruction**

This is the main endpoint. Frontend sends one request, gets back everything needed to execute.

**Request:**
```json
{
  "solanaPubkey": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "amountIn": "1000000",
  "market": "0x1234567890123456789012345678901234567890",
  "slippageBps": 50
}
```

**Response:**
```json
{
  "success": true,
  "solanaPubkey": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "evmAddress": "0xcb373e47d769b06dee02f05c86dd8790e0358aee",
  "walletCreated": false,
  
  "ipfs": {
    "hashes": ["Qm...", "Qm...", "Qm..."],
    "urls": ["https://ipfs.io/ipfs/Qm...", "..."]
  },
  
  "solana": {
    "instructions": [
      {
        "programId": "GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y",
        "keys": [
          { "pubkey": "...", "isSigner": false, "isWritable": true },
          ...
        ],
        "data": "base64-encoded-instruction-data"
      }
    ],
    "computeUnits": 350000,
    "recentBlockhash": "..."
  },
  
  "swap": {
    "amountIn": "1000000",
    "market": "0x...",
    "slippageBps": 50,
    "destinationChain": "arbitrum",
    "destinationChainId": 42161
  },
  
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

**What happens internally (all atomic):**
1. **Wallet Mapping**: Gets existing EVM wallet or creates new one
2. **Swap Calldata**: Builds 0x swap (USDT → sUSDAI) + Pendle approval + Pendle swap
3. **IPFS Upload**: Uploads encoded actions to IPFS
4. **Instruction Build**: Constructs Solana Action Box instruction

**Frontend Usage:**
```typescript
// 1. Call the API
const response = await fetch('/api/pendle/prepare-swap', {
  method: 'POST',
  body: JSON.stringify({
    solanaPubkey: wallet.publicKey.toString(),
    amountIn: "1000000",
    market: "0x...",
    slippageBps: 50
  })
});
const data = await response.json();

// 2. Build transaction from returned instructions
const tx = new Transaction();
tx.recentBlockhash = data.solana.recentBlockhash;
tx.feePayer = wallet.publicKey;

for (const ix of data.solana.instructions) {
  tx.add({
    programId: new PublicKey(ix.programId),
    keys: ix.keys.map(k => ({
      pubkey: new PublicKey(k.pubkey),
      isSigner: k.isSigner,
      isWritable: k.isWritable
    })),
    data: Buffer.from(ix.data, 'base64')
  });
}

// 3. Sign and send
const signature = await wallet.sendTransaction(tx, connection);
```

---

### `GET /api/wallet/:solanaPubkey` (Utility)
**Get or Create EVM wallet mapping - standalone utility**

Use this if you only need the wallet mapping without building a swap.

**Response:**
```json
{
  "success": true,
  "solanaPubkey": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "evmAddress": "0xcb373e47d769b06dee02f05c86dd8790e0358aee",
  "keyId": "Key#0xcb373e47d769b06dee02f05c86dd8790e0358aee",
  "chainId": "all",
  "created": false
}
```


## Setup

### Prerequisites

- Node.js 18+
- CubeSigner CLI installed and configured
- Cubist WASM policy deployed

### Installation

```bash
cd api-server
npm install
```

### Configuration

Create `.env.local`:

```bash
# Cubist
CUBIST_POLICY_NAME=skate_wallet_provisioner
CUBIST_POLICY_KEY_ID=Key#0x...

# Pendle
PENDLE_ROUTER=0x0000000001E4ef00d069e71d6bA041b0A16F7eA0

# IPFS (Pinata)
PINATA_JWT=...
# OR
PINATA_API_KEY=...
PINATA_SECRET_KEY=...

# 0x API
ZEROX_API_KEY=...

# Solana
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
ACTION_BOX_PROGRAM_ID=GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y
```

### Running

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

### Testing

```bash
npm test
npm run test:watch
```

## Key Features

- ✅ **Single Atomic API Call**: One request does everything - wallet, calldata, IPFS, instruction
- ✅ **Frontend-Friendly**: Returns serialized Solana instruction for direct use
- ✅ **No Admin Controls**: Public API, no authentication required
- ✅ **Wallet Auto-Provisioning**: EVM wallet created automatically if needed
- ✅ **IPFS Integration**: Calldata uploaded to IPFS automatically
- ✅ **Complete Swap Flow**: 0x swap + Pendle approval + Pendle swap in one call

## Removed Endpoints

- ❌ `/api/wallet/provision` - Merged into atomic flow
- ❌ `/api/wallet/mapping` - Removed (mapping is handled atomically)
- ❌ `/api/pendle/build-swap` - Merged into `/api/pendle/prepare-swap`
- ❌ `/api/pendle/execute-swap` - Replaced by `/api/pendle/prepare-swap` (frontend executes)
- ❌ `/api/pendle/usdt-to-pt` - Removed (internal logic only)

## Notes

- **Single API call** does everything - no need for multiple requests
- **Frontend signs the transaction** - API just prepares the instruction
- Wallet provisioning is **atomic** - creates key and stores mapping if needed
- Calldata pushed to **IPFS** automatically
- EVM wallet assumed to have USDT and ETH for gas (as per requirements)

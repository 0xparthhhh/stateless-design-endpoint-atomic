/**
 * Action Standard Format
 * 
 * This defines a standard format for encoding actions in calldata that will be
 * signed and emitted from Solana Action Box and decoded/executed by the relayer.
 * 
 * Format (ABI-encoded):
 * - actionType: uint8 (1 byte) - The type of action to execute
 * - compressedFlag: uint8 (1 byte) - Always 0x01 (data is always compressed)
 * - target: address (20 bytes) - The target contract address (or zero address for native transfers)
 * - value: uint256 (32 bytes) - The amount of native token to send (for transfers or contract calls)
 * - dataLength: uint16 (2 bytes) - Length of the data payload
 * - data: bytes (variable length) - The action-specific data payload (may be compressed)
 * 
 * Total minimum size: 1 + 1 + 20 + 32 + 2 = 56 bytes
 */

export enum ActionType {
  /**
   * Execute a contract call
   * data: ABI-encoded function call (function selector + parameters)
   */
  EXECUTE = 0x01,
  
  /**
   * Transfer native tokens (ETH)
   * target: recipient address
   * value: amount to transfer
   * data: empty or additional metadata
   */
  TRANSFER_NATIVE = 0x02,
  
  /**
   * Transfer ERC20 tokens
   * target: ERC20 token contract address
   * value: amount to transfer (uint256)
   * data: ABI-encoded transfer(address to, uint256 amount) or transferFrom(...)
   */
  TRANSFER_ERC20 = 0x03,
  
  /**
   * Batch execute multiple actions
   * target: zero address
   * value: total value to send
   * data: ABI-encoded array of Action structs
   */
  BATCH = 0x04,
  
  /**
   * Delegate call to a contract
   * target: contract to delegate call
   * value: amount of native token
   * data: ABI-encoded function call
   */
  DELEGATE_CALL = 0x05,
  
  /**
   * Custom action - extensible for future action types
   * target: custom contract address
   * value: custom value
   * data: custom encoded data
   */
  CUSTOM = 0xFF,
}

/**
 * Decoded action from calldata
 */
export interface DecodedAction {
  actionType: ActionType;
  target: string;
  value: bigint;
  data: string; // hex string with 0x prefix
}

/**
 * Batch action structure
 */
export interface BatchAction {
  actions: DecodedAction[];
  totalValue: bigint;
}

/**
 * Transfer ERC20 action parameters
 */
export interface TransferERC20Params {
  token: string; // ERC20 token address
  to: string; // recipient address
  amount: bigint;
}

/**
 * Action execution result
 */
export interface ActionExecutionResult {
  success: boolean;
  txHash?: string;
  error?: string;
  evmAddress: string;
}


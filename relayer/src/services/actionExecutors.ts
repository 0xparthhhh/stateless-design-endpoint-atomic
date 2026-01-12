import { ethers } from 'ethers';
import { ActionType, DecodedAction, ActionExecutionResult } from '../types/actionStandard';
import { CubistExecutorService } from '../../services/cubistExecutor.js';
import { CalldataDecoder } from '../utils/calldataDecoder';

/**
 * Action Executors
 * 
 * Handles execution of different action types through Cubist
 */
export class ActionExecutors {
  /**
   * Execute a decoded action
   */
  static async executeAction(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<ActionExecutionResult> {
    const wallet = await CubistExecutorService.getOrProvisionWallet(solanaAddress, chainId);
    const evmAddress = wallet.evmAddress;

    try {
      let txHash: string;

      switch (action.actionType) {
        case ActionType.EXECUTE:
          txHash = await this.executeContractCall(solanaAddress, action, chainId);
          break;

        case ActionType.TRANSFER_NATIVE:
          txHash = await this.executeNativeTransfer(solanaAddress, action, chainId);
          break;

        case ActionType.TRANSFER_ERC20:
          txHash = await this.executeERC20Transfer(solanaAddress, action, chainId);
          break;

        case ActionType.BATCH:
          txHash = await this.executeBatch(solanaAddress, action, chainId);
          break;

        case ActionType.DELEGATE_CALL:
          txHash = await this.executeDelegateCall(solanaAddress, action, chainId);
          break;

        case ActionType.CUSTOM:
          txHash = await this.executeCustom(solanaAddress, action, chainId);
          break;

        default:
          throw new Error(
            `Unsupported action type: ${action.actionType} (${CalldataDecoder.getActionTypeName(action.actionType)})`
          );
      }

      return {
        success: true,
        txHash,
        evmAddress,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || String(error),
        evmAddress,
      };
    }
  }

  /**
   * Execute a contract call (EXECUTE action)
   */
  private static async executeContractCall(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing contract call to ${action.target}`);
    console.log(`  Value: ${action.value.toString()}`);
    console.log(`  Data: ${action.data}`);

    return await CubistExecutorService.executeTransaction(
      solanaAddress,
      action.target,
      action.data,
      action.value,
      chainId
    );
  }

  /**
   * Execute a native token transfer (TRANSFER_NATIVE action)
   */
  private static async executeNativeTransfer(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing native transfer to ${action.target}`);
    console.log(`  Amount: ${action.value.toString()} wei`);

    if (action.value === 0n) {
      throw new Error('Transfer amount cannot be zero');
    }

    // For native transfer, we send ETH to the target address
    // The data field should be empty or contain additional metadata
    const data = action.data === '0x' || action.data.length <= 2 ? '0x' : action.data;

    return await CubistExecutorService.executeTransaction(
      solanaAddress,
      action.target,
      data,
      action.value,
      chainId
    );
  }

  /**
   * Execute an ERC20 token transfer (TRANSFER_ERC20 action)
   */
  private static async executeERC20Transfer(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing ERC20 transfer`);
    console.log(`  Token: ${action.target}`);
    console.log(`  Data: ${action.data}`);

    // The data field should contain the encoded transfer/transferFrom call
    // Verify it's a valid function call
    if (action.data === '0x' || action.data.length < 10) {
      throw new Error('Invalid ERC20 transfer data: must contain function call');
    }

    // Execute the transfer call on the token contract
    return await CubistExecutorService.executeTransaction(
      solanaAddress,
      action.target,
      action.data,
      action.value, // Usually 0 for ERC20 transfers, but allow it
      chainId
    );
  }

  /**
   * Execute a batch of actions (BATCH action)
   */
  private static async executeBatch(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing batch action`);

    // Decode the batch from the data field
    // The data field contains ABI-encoded array of actions
    const batchData = ethers.getBytes(action.data);
    
    // The data should be ABI-encoded as:
    // - offset to array (32 bytes)
    // - array length (32 bytes)
    // - array elements (each action encoded)
    
    if (batchData.length < 64) {
      throw new Error('Invalid batch action data: too short');
    }

    // Skip offset (first 32 bytes)
    const arrayLengthBytes = batchData.slice(32, 64);
    const arrayLength = Number(BigInt(ethers.hexlify(arrayLengthBytes)));

    if (arrayLength === 0) {
      throw new Error('Batch action cannot be empty');
    }

    const actions: DecodedAction[] = [];
    let offset = 64; // Start after offset and length

    for (let i = 0; i < arrayLength; i++) {
      // Each action in the batch is encoded as:
      // - actionType (1 byte)
      // - target (20 bytes, padded to 32)
      // - value (32 bytes)
      // - dataOffset (32 bytes) - offset to data
      // - dataLength (32 bytes)
      // - data (variable)

      if (batchData.length < offset + 97) {
        throw new Error(`Batch action ${i}: incomplete action data`);
      }

      const actionType = batchData[offset] as ActionType;
      offset += 1;

      // Skip padding (12 bytes) to get target address
      const targetBytes = batchData.slice(offset + 12, offset + 32);
      const target = ethers.getAddress(ethers.hexlify(targetBytes));
      offset += 32;

      const valueBytes = batchData.slice(offset, offset + 32);
      const value = BigInt(ethers.hexlify(valueBytes));
      offset += 32;

      // Skip dataOffset (32 bytes)
      offset += 32;

      const dataLengthBytes = batchData.slice(offset, offset + 32);
      const dataLength = Number(BigInt(ethers.hexlify(dataLengthBytes)));
      offset += 32;

      if (batchData.length < offset + dataLength) {
        throw new Error(`Batch action ${i}: incomplete data`);
      }

      const actionDataBytes = batchData.slice(offset, offset + dataLength);
      const data = ethers.hexlify(actionDataBytes);
      offset += dataLength;

      // Align to 32 bytes for next element
      offset = Math.ceil(offset / 32) * 32;

      actions.push({
        actionType,
        target,
        value,
        data,
      });
    }

    console.log(`  Batch contains ${actions.length} actions`);
    console.log(`  Total value: ${action.value.toString()}`);

    // For batch execution, we execute multiple transactions sequentially
    const txHashes: string[] = [];

    for (let i = 0; i < actions.length; i++) {
      const subAction = actions[i];
      console.log(`  Executing batch action ${i + 1}/${actions.length}: ${CalldataDecoder.getActionTypeName(subAction.actionType)}`);

      const result = await this.executeAction(solanaAddress, subAction, chainId);
      if (!result.success) {
        throw new Error(`Batch action ${i + 1} failed: ${result.error}`);
      }
      txHashes.push(result.txHash!);
    }

    // Return the last transaction hash
    // In production, you might want to return all hashes
    return txHashes[txHashes.length - 1];
  }

  /**
   * Execute a delegate call (DELEGATE_CALL action)
   * WARNING: Delegate calls are dangerous and should be used with extreme caution
   * Note: Standard EVM transactions don't support delegate calls directly
   * This would need to be executed through a proxy contract
   */
  private static async executeDelegateCall(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing delegate call to ${action.target}`);
    console.log(`  WARNING: Delegate calls can be dangerous!`);

    // Note: Standard transactions don't support delegate calls
    // This would need to go through a proxy contract that performs the delegate call
    // For now, we'll treat it as a regular call
    console.warn('Delegate call execution - using standard call (not true delegate call)');
    
    return await CubistExecutorService.executeTransaction(
      solanaAddress,
      action.target,
      action.data,
      action.value,
      chainId
    );
  }

  /**
   * Execute a custom action (CUSTOM action)
   */
  private static async executeCustom(
    solanaAddress: string,
    action: DecodedAction,
    chainId?: number
  ): Promise<string> {
    console.log(`Executing custom action to ${action.target}`);
    console.log(`  Value: ${action.value.toString()}`);
    console.log(`  Data: ${action.data}`);

    // Custom actions are executed as regular contract calls
    // The interpretation of the data is up to the target contract
    return await CubistExecutorService.executeTransaction(
      solanaAddress,
      action.target,
      action.data,
      action.value,
      chainId
    );
  }

  /**
   * Validate an action before execution
   */
  static validateAction(action: DecodedAction): { valid: boolean; error?: string } {
    // Validate action type
    if (!CalldataDecoder.isValidActionType(action.actionType)) {
      return {
        valid: false,
        error: `Invalid action type: ${action.actionType}`,
      };
    }

    // Validate target address
    if (!ethers.isAddress(action.target)) {
      return {
        valid: false,
        error: `Invalid target address: ${action.target}`,
      };
    }

    // Validate value (should be non-negative)
    if (action.value < 0n) {
      return {
        valid: false,
        error: `Invalid value: ${action.value} (must be non-negative)`,
      };
    }

    // Validate data format
    try {
      ethers.getBytes(action.data);
    } catch (error: any) {
      return {
        valid: false,
        error: `Invalid data format: ${error.message}`,
      };
    }

    // Action-specific validations
    switch (action.actionType) {
      case ActionType.TRANSFER_NATIVE:
        if (action.value === 0n) {
          return {
            valid: false,
            error: 'Transfer amount cannot be zero',
          };
        }
        break;

      case ActionType.TRANSFER_ERC20:
        if (action.data === '0x' || action.data.length < 10) {
          return {
            valid: false,
            error: 'ERC20 transfer must include function call data',
          };
        }
        break;
    }

    return { valid: true };
  }
}


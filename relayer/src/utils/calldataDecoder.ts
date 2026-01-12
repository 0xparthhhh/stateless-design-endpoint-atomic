import { ethers } from 'ethers';
import { ActionType, DecodedAction, BatchAction } from '../types/actionStandard';

/**
 * Calldata Decoder
 * 
 * Decodes calldata according to the Action Standard Format:
 * - actionType: uint8 (1 byte)
 * - compressedFlag: uint8 (1 byte) - 0x00 = not compressed, 0x01 = compressed
 * - target: address (20 bytes)
 * - value: uint256 (32 bytes)
 * - dataLength: uint16 (2 bytes)
 * - data: bytes (variable length, may be compressed)
 */
export class CalldataDecoder {
  /**
   * Decode a single action from calldata (no compression)
   */
  static decodeAction(calldata: Uint8Array): DecodedAction {
    if (calldata.length < 56) {
      throw new Error(
        `Calldata too short: expected at least 56 bytes (got ${calldata.length}). ` +
        `Format: actionType(1) + compressedFlag(1) + target(20) + value(32) + dataLength(2) + data(variable)`
      );
    }

    let offset = 0;

    // Decode actionType (1 byte)
    const actionType = calldata[offset] as ActionType;
    offset += 1;

    // Decode compressedFlag (1 byte) - expect 0x00 (not compressed, data stored on IPFS)
    const compressedFlag = calldata[offset];
    if (compressedFlag !== 0x00) {
      throw new Error(`Invalid compressedFlag: expected 0x00 (not compressed), got 0x${compressedFlag.toString(16).padStart(2, '0')}`);
    }
    offset += 1;

    // Decode target address (20 bytes)
    const targetBytes = calldata.slice(offset, offset + 20);
    const target = ethers.getAddress(ethers.hexlify(targetBytes));
    offset += 20;

    // Decode value (32 bytes, uint256)
    const valueBytes = calldata.slice(offset, offset + 32);
    const value = BigInt(ethers.hexlify(valueBytes));
    offset += 32;

    // Decode dataLength (2 bytes, uint16, little-endian)
    const dataLengthBytes = calldata.slice(offset, offset + 2);
    const dataLength = dataLengthBytes[0] | (dataLengthBytes[1] << 8);
    offset += 2;

    // Validate data length
    if (calldata.length < offset + dataLength) {
      throw new Error(
        `Calldata incomplete: expected ${offset + dataLength} bytes, got ${calldata.length}`
      );
    }

    // Decode data (variable length) - use raw bytes directly (no decompression)
    const dataBytes = calldata.slice(offset, offset + dataLength);
    
    // Convert raw bytes to hex string
    const data = ethers.hexlify(dataBytes);

    return {
      actionType,
      target,
      value,
      data,
    };
  }

  /**
   * Decode a batch action
   * The data field should contain ABI-encoded array of actions
   */
  static decodeBatchAction(calldata: Uint8Array): BatchAction {
    const mainAction = this.decodeAction(calldata);
    
    if (mainAction.actionType !== ActionType.BATCH) {
      throw new Error('Not a batch action');
    }

    // Decode the data field which contains ABI-encoded actions
    const dataBytes = ethers.getBytes(mainAction.data);
    
    // The data should be ABI-encoded as:
    // - offset to array (32 bytes)
    // - array length (32 bytes)
    // - array elements (each action encoded)
    
    if (dataBytes.length < 64) {
      throw new Error('Invalid batch action data: too short');
    }

    // Skip offset (first 32 bytes)
    const arrayLengthBytes = dataBytes.slice(32, 64);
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

      if (dataBytes.length < offset + 97) {
        throw new Error(`Batch action ${i}: incomplete action data`);
      }

      const actionType = dataBytes[offset] as ActionType;
      offset += 1;

      // Skip padding (12 bytes) to get target address
      const targetBytes = dataBytes.slice(offset + 12, offset + 32);
      const target = ethers.getAddress(ethers.hexlify(targetBytes));
      offset += 32;

      const valueBytes = dataBytes.slice(offset, offset + 32);
      const value = BigInt(ethers.hexlify(valueBytes));
      offset += 32;

      // Skip dataOffset (32 bytes)
      offset += 32;

      const dataLengthBytes = dataBytes.slice(offset, offset + 32);
      const dataLength = Number(BigInt(ethers.hexlify(dataLengthBytes)));
      offset += 32;

      if (dataBytes.length < offset + dataLength) {
        throw new Error(`Batch action ${i}: incomplete data`);
      }

      const actionDataBytes = dataBytes.slice(offset, offset + dataLength);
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

    return {
      actions,
      totalValue: mainAction.value,
    };
  }

  /**
   * Validate action type
   */
  static isValidActionType(actionType: number): actionType is ActionType {
    return Object.values(ActionType).includes(actionType as ActionType);
  }

  /**
   * Get action type name for logging
   */
  static getActionTypeName(actionType: ActionType): string {
    const names: Record<ActionType, string> = {
      [ActionType.EXECUTE]: 'EXECUTE',
      [ActionType.TRANSFER_NATIVE]: 'TRANSFER_NATIVE',
      [ActionType.TRANSFER_ERC20]: 'TRANSFER_ERC20',
      [ActionType.BATCH]: 'BATCH',
      [ActionType.DELEGATE_CALL]: 'DELEGATE_CALL',
      [ActionType.CUSTOM]: 'CUSTOM',
    };
    return names[actionType] || `UNKNOWN(${actionType})`;
  }
}


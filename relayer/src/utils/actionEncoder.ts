import { ethers } from 'ethers';
import { ActionType, DecodedAction, TransferERC20Params } from '../types/actionStandard';

/**
 * Action Encoder
 * 
 * Utility functions to encode actions in the standard format for signing on Solana
 */
export class ActionEncoder {
  /**
   * Encode a single action
   */
  static encodeAction(
    actionType: ActionType,
    target: string,
    value: bigint | string | number,
    data: string | Uint8Array = '0x'
  ): Uint8Array {
    const valueBigInt = typeof value === 'bigint' ? value : BigInt(value);
    const dataBytes = typeof data === 'string' ? ethers.getBytes(data) : data;
    const dataLength = dataBytes.length;

    if (dataLength > 65535) {
      throw new Error('Data length exceeds maximum (65535 bytes)');
    }

    // Encode: actionType(1) + target(20) + value(32) + dataLength(2) + data(variable)
    const encoded = new Uint8Array(1 + 20 + 32 + 2 + dataLength);

    let offset = 0;

    // actionType (1 byte)
    encoded[offset] = actionType;
    offset += 1;

    // target (20 bytes)
    const targetBytes = ethers.getBytes(ethers.getAddress(target));
    encoded.set(targetBytes, offset);
    offset += 20;

    // value (32 bytes, big-endian)
    const valueBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(valueBigInt), 32));
    encoded.set(valueBytes, offset);
    offset += 32;

    // dataLength (2 bytes, little-endian)
    encoded[offset] = dataLength & 0xFF;
    encoded[offset + 1] = (dataLength >> 8) & 0xFF;
    offset += 2;

    // data (variable length)
    encoded.set(dataBytes, offset);

    return encoded;
  }

  /**
   * Encode an EXECUTE action
   */
  static encodeExecute(
    target: string,
    functionData: string | Uint8Array,
    value: bigint | string | number = 0
  ): Uint8Array {
    const data = typeof functionData === 'string' ? functionData : ethers.hexlify(functionData);
    return this.encodeAction(ActionType.EXECUTE, target, value, data);
  }

  /**
   * Encode a TRANSFER_NATIVE action
   */
  static encodeTransferNative(
    to: string,
    amount: bigint | string | number
  ): Uint8Array {
    return this.encodeAction(ActionType.TRANSFER_NATIVE, to, amount, '0x');
  }

  /**
   * Encode a TRANSFER_ERC20 action
   */
  static encodeTransferERC20(
    params: TransferERC20Params,
    useTransferFrom: boolean = false
  ): Uint8Array {
    // Encode transfer or transferFrom function call
    const iface = new ethers.Interface([
      'function transfer(address to, uint256 amount) returns (bool)',
      'function transferFrom(address from, address to, uint256 amount) returns (bool)',
    ]);

    let functionData: string;
    if (useTransferFrom) {
      // For transferFrom, we need the 'from' address - this should be the SCW
      // The user should provide it, but for now we'll use a placeholder
      // In practice, the SCW address should be known
      throw new Error('transferFrom encoding requires from address - use encodeTransferERC20From');
    } else {
      functionData = iface.encodeFunctionData('transfer', [params.to, params.amount]);
    }

    return this.encodeAction(ActionType.TRANSFER_ERC20, params.token, 0, functionData);
  }

  /**
   * Encode a TRANSFER_ERC20 action with transferFrom
   */
  static encodeTransferERC20From(
    token: string,
    from: string,
    to: string,
    amount: bigint | string | number
  ): Uint8Array {
    const iface = new ethers.Interface([
      'function transferFrom(address from, address to, uint256 amount) returns (bool)',
    ]);

    const functionData = iface.encodeFunctionData('transferFrom', [from, to, amount]);
    return this.encodeAction(ActionType.TRANSFER_ERC20, token, 0, functionData);
  }

  /**
   * Encode a BATCH action
   * Note: This is a simplified version. Full ABI encoding would be more complex.
   */
  static encodeBatch(
    actions: DecodedAction[],
    totalValue: bigint | string | number = 0
  ): Uint8Array {
    // For batch encoding, we need to ABI-encode the array of actions
    // This is complex, so we'll create a simplified version
    // In production, you might want to use a proper ABI encoder

    // For now, encode as: [action1_bytes][action2_bytes]...
    // Each action is encoded as: actionType(1) + target(32 padded) + value(32) + dataOffset(32) + dataLength(32) + data(variable)

    const encodedActions: Uint8Array[] = [];
    let totalDataLength = 0;

    for (const action of actions) {
      const actionDataBytes = ethers.getBytes(action.data);
      const actionDataLength = actionDataBytes.length;

      // Each action: 1 + 32 + 32 + 32 + 32 + dataLength = 129 + dataLength
      const actionEncoded = new Uint8Array(129 + actionDataLength);
      let offset = 0;

      // actionType (1 byte)
      actionEncoded[offset] = action.actionType;
      offset += 1;

      // target (32 bytes, padded)
      const targetBytes = ethers.getBytes(ethers.getAddress(action.target));
      actionEncoded.set(ethers.getBytes(ethers.zeroPadBytes(targetBytes, 32)), offset);
      offset += 32;

      // value (32 bytes)
      const valueBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(action.value), 32));
      actionEncoded.set(valueBytes, offset);
      offset += 32;

      // dataOffset (32 bytes) - offset from start of array data
      // This is complex in ABI encoding, for simplicity we'll use a fixed offset
      const dataOffsetBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(BigInt(offset + 32)), 32));
      actionEncoded.set(dataOffsetBytes, offset);
      offset += 32;

      // dataLength (32 bytes)
      const dataLengthBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(BigInt(actionDataLength)), 32));
      actionEncoded.set(dataLengthBytes, offset);
      offset += 32;

      // data (variable)
      actionEncoded.set(actionDataBytes, offset);

      encodedActions.push(actionEncoded);
      totalDataLength += actionEncoded.length;
    }

    // Encode as ABI array: offset(32) + length(32) + elements
    const arrayOffset = 64; // offset(32) + length(32)
    const arrayLength = actions.length;

    const batchData = new Uint8Array(arrayOffset + totalDataLength);

    // offset (32 bytes)
    const offsetBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(BigInt(arrayOffset)), 32));
    batchData.set(offsetBytes, 0);

    // length (32 bytes)
    const lengthBytes = ethers.getBytes(ethers.zeroPadValue(ethers.toBeHex(BigInt(arrayLength)), 32));
    batchData.set(lengthBytes, 32);

    // elements
    let dataOffset = arrayOffset;
    for (const encodedAction of encodedActions) {
      batchData.set(encodedAction, dataOffset);
      dataOffset += encodedAction.length;
    }

    return this.encodeAction(ActionType.BATCH, ethers.ZeroAddress, totalValue, batchData);
  }

  /**
   * Encode a DELEGATE_CALL action
   */
  static encodeDelegateCall(
    target: string,
    functionData: string | Uint8Array,
    value: bigint | string | number = 0
  ): Uint8Array {
    const data = typeof functionData === 'string' ? functionData : ethers.hexlify(functionData);
    return this.encodeAction(ActionType.DELEGATE_CALL, target, value, data);
  }

  /**
   * Encode a CUSTOM action
   */
  static encodeCustom(
    target: string,
    customData: string | Uint8Array,
    value: bigint | string | number = 0
  ): Uint8Array {
    const data = typeof customData === 'string' ? customData : ethers.hexlify(customData);
    return this.encodeAction(ActionType.CUSTOM, target, value, data);
  }
}


export const ActionType = {
  EXECUTE: 0x01,
  TRANSFER_NATIVE: 0x02,
  TRANSFER_ERC20: 0x03,
  BATCH: 0x04,
  DELEGATE_CALL: 0x05,
  CUSTOM: 0xff,
} as const;

export type ActionType = typeof ActionType[keyof typeof ActionType];

/**
 * Action Encoder Service
 * Encodes EVM calldata in Action Standard Format for Solana Action Box
 */
export class ActionEncoderService {
  static ActionType = ActionType;
  /**
   * Encode action in Action Standard Format
   * @param actionType - Action type (see ActionType enum)
   * @param target - Target contract address
   * @param value - Value to send (in wei)
   * @param data - Calldata (hex string or Buffer)
   * @returns Encoded action buffer
   */
  static encodeAction(
    actionType: number,
    target: string,
    value: bigint | string | number,
    data: string | Buffer = "0x"
  ): Buffer {
    const valueBigInt = typeof value === "bigint" ? value : BigInt(value);
    const dataBytes = typeof data === "string" 
      ? Buffer.from(data.startsWith("0x") ? data.slice(2) : data, "hex")
      : data;

    const dataLength = dataBytes.length;
    if (dataLength > 65535) throw new Error("Data too long");

    const encoded = Buffer.alloc(56 + dataLength);
    let offset = 0;

    encoded[offset++] = actionType;
    encoded[offset++] = 0x00;

    const targetBytes = Buffer.from(target.replace("0x", ""), "hex");
    if (targetBytes.length !== 20) throw new Error("Invalid target address length");
    targetBytes.copy(encoded, offset);
    offset += 20;

    const valueHex = valueBigInt.toString(16).padStart(64, "0");
    Buffer.from(valueHex, "hex").copy(encoded, offset);
    offset += 32;

    encoded.writeUInt16LE(dataLength, offset);
    offset += 2;

    dataBytes.copy(encoded, offset);

    return encoded;
  }

  /**
   * Decode action from Action Standard Format
   * @param data - Encoded action buffer
   * @returns Decoded action
   */
  static decodeAction(data: Buffer): { actionType: number; target: string; value: bigint; data: Buffer } {
    if (data.length < 56) {
      throw new Error("Invalid action data: too short");
    }

    let offset = 0;
    const actionType = data[offset++];
    offset++;
    
    const targetBytes = data.slice(offset, offset + 20);
    const target = "0x" + Buffer.from(targetBytes).toString("hex");
    offset += 20;

    const valueBytes = data.slice(offset, offset + 32);
    const value = BigInt("0x" + Buffer.from(valueBytes).toString("hex"));
    offset += 32;

    const dataLength = data.readUInt16LE(offset);
    offset += 2;

    const actionData = data.slice(offset, offset + dataLength);

    return {
      actionType,
      target,
      value,
      data: actionData,
    };
  }
}


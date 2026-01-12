import {
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";
import { Program, AnchorProvider, Idl } from "@coral-xyz/anchor";
import { ChainConfigManager, ChainType } from "../config/chains";
import idlJson from "../../../resources/action_box/idl/action_box.json";
import { ActionBox } from "../../../resources/action_box/types/action_box";

// Program ID from the IDL
const ACTION_BOX_PROGRAM_ID = new PublicKey(idlJson.address);

// PDA seeds from IDL
const STATELESS_NONCE_SEED = Buffer.from("stateless_nonce");
const STATELESS_ACTION_COUNTER_SEED = Buffer.from("stateless_action_counter");

/**
 * Solana Action Box Service
 * Handles interaction with Solana Action Box program using create_stateless_action
 */
export class SolanaActionBoxService {
  private connection: Connection;
  private sourceChainConfig;
  private program: Program<ActionBox>;

  constructor(sourceChainId?: string) {
    // Use provided chain or default to configured source chain
    this.sourceChainConfig = sourceChainId
      ? ChainConfigManager.getChain(sourceChainId)
      : ChainConfigManager.getSourceChain();

    if (this.sourceChainConfig.type !== ChainType.SOLANA) {
      throw new Error(`Source chain must be Solana, got: ${this.sourceChainConfig.type}`);
    }

    this.connection = new Connection(this.sourceChainConfig.rpcUrl, "confirmed");

    // Initialize Anchor program with IDL
    const dummyProvider = new AnchorProvider(
      this.connection,
      { publicKey: ACTION_BOX_PROGRAM_ID } as any,
      { commitment: "confirmed" }
    );

    this.program = new Program(idlJson as ActionBox, dummyProvider);
  }

  /**
   * Get the nonce PDA for a signer
   */
  getNonceAccountPDA(signer: PublicKey): [PublicKey, number] {
    return PublicKey.findProgramAddressSync(
      [STATELESS_NONCE_SEED, signer.toBuffer()],
      ACTION_BOX_PROGRAM_ID
    );
  }

  /**
   * Get the action counter PDA
   */
  getActionCounterPDA(): [PublicKey, number] {
    return PublicKey.findProgramAddressSync(
      [STATELESS_ACTION_COUNTER_SEED],
      ACTION_BOX_PROGRAM_ID
    );
  }

  /**
   * Get the current nonce for a signer
   */
  async getCurrentNonce(signer: PublicKey): Promise<number> {
    const [nonceAccountPDA] = this.getNonceAccountPDA(signer);

    try {
      const accountInfo = await this.connection.getAccountInfo(nonceAccountPDA);
      if (accountInfo && accountInfo.data.length >= 16) {
        // NonceAccount: 8 byte discriminator + 32 byte signer + 8 byte nonce
        // Skip discriminator (8) + signer (32) = 40, then read nonce
        return Number(accountInfo.data.readBigUInt64LE(40));
      }
    } catch (error) {
      // Nonce account doesn't exist yet
    }
    return 0;
  }

  /**
   * Build create_stateless_action instruction
   * @param signer - The signer's public key
   * @param calldata - The encoded calldata (Buffer)
   * @returns Transaction instruction
   */
  buildCreateStatelessActionInstruction(
    signer: PublicKey,
    calldata: Buffer
  ): TransactionInstruction {
    const [nonceAccountPDA] = this.getNonceAccountPDA(signer);
    const [actionCounterPDA] = this.getActionCounterPDA();

    // Discriminator for create_stateless_action from IDL
    const discriminator = Buffer.from([95, 87, 89, 234, 57, 210, 225, 251]);

    // Encode calldata as bytes (4-byte length prefix + data)
    const lengthPrefix = Buffer.alloc(4);
    lengthPrefix.writeUInt32LE(calldata.length, 0);

    const instructionData = Buffer.concat([discriminator, lengthPrefix, calldata]);

    return {
      programId: ACTION_BOX_PROGRAM_ID,
      keys: [
        { pubkey: nonceAccountPDA, isSigner: false, isWritable: true },
        { pubkey: actionCounterPDA, isSigner: false, isWritable: true },
        { pubkey: signer, isSigner: true, isWritable: true },
        { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: instructionData,
    };
  }

  /**
   * Build multicall instructions for create_stateless_action (for frontend execution)
   * Returns the raw instructions that frontend can include in their transaction
   * @param solanaPubkey - Solana public key (user's wallet)
   * @param calldatas - Array of encoded calldatas (Buffer[])
   * @returns Instructions and metadata for frontend to build transaction
   */
  async buildMulticallInstruction(
    solanaPubkey: string,
    calldatas: Buffer[]
  ): Promise<{
    instructions: TransactionInstruction[];
    computeUnits: number;
    recentBlockhash: string;
    actionIds: number[];
    nonceAccountPDA: string;
    actionCounterPDA: string;
  }> {
    if (calldatas.length === 0) {
      throw new Error("At least one calldata is required");
    }

    const signerPubkey = new PublicKey(solanaPubkey);
    const [nonceAccountPDA] = this.getNonceAccountPDA(signerPubkey);
    const [actionCounterPDA] = this.getActionCounterPDA();

    const currentNonce = await this.getCurrentNonce(signerPubkey);
    const instructions: TransactionInstruction[] = [];
    const actionIds: number[] = [];

    // Build instructions for each calldata
    for (let i = 0; i < calldatas.length; i++) {
      const calldata = calldatas[i];
      const ix = this.buildCreateStatelessActionInstruction(signerPubkey, calldata);
      instructions.push(ix);
      actionIds.push(currentNonce + i);
    }

    // Get recent blockhash
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const computeUnits = calldatas.length * 100000 + 50000;

    return {
      instructions,
      computeUnits,
      recentBlockhash: blockhash,
      actionIds,
      nonceAccountPDA: nonceAccountPDA.toString(),
      actionCounterPDA: actionCounterPDA.toString(),
    };
  }

  /**
   * Build a single create_stateless_action instruction for frontend
   * @param solanaPubkey - Solana public key (user's wallet)
   * @param calldata - Encoded calldata (Buffer)
   * @returns Instruction and metadata for frontend
   */
  async buildSingleInstruction(
    solanaPubkey: string,
    calldata: Buffer
  ): Promise<{
    instruction: TransactionInstruction;
    computeUnits: number;
    recentBlockhash: string;
    actionId: number;
    nonceAccountPDA: string;
    actionCounterPDA: string;
  }> {
    const result = await this.buildMulticallInstruction(solanaPubkey, [calldata]);

    return {
      instruction: result.instructions[0],
      computeUnits: result.computeUnits,
      recentBlockhash: result.recentBlockhash,
      actionId: result.actionIds[0],
      nonceAccountPDA: result.nonceAccountPDA,
      actionCounterPDA: result.actionCounterPDA,
    };
  }
}

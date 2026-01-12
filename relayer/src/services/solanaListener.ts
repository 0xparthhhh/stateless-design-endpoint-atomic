import { Connection, PublicKey, ParsedTransactionWithMeta } from '@solana/web3.js';
import { EventParser, Program, AnchorProvider, Idl } from '@coral-xyz/anchor';
import bs58 from 'bs58';
import type { ActionBox } from '@resources/action_box/types/action_box';
import idlJson from '@resources/action_box/idl/action_box.json';

/**
 * ActionCreated event structure from the Solana program
 */
export interface StatelessActionEvent {
  actionId: bigint;
  signer: PublicKey;
  calldata: Uint8Array;
  nonce: bigint;
}

/**
 * Service for listening to Solana program events
 */
export class SolanaListener {
  private connection: Connection;
  private programId: PublicKey;
  private eventParser: EventParser | null = null;
  private program: Program<ActionBox> | null = null;
  private lastProcessedSlot: number | null = null;
  private processedSignatures: Set<string> = new Set();

  constructor(connection: Connection, programId: PublicKey, typesPath?: string) {
    this.connection = connection;
    this.programId = programId;

    // Try to load IDL for proper event parsing
    // Using the JSON IDL file (which matches the TypeScript types)
    try {
      // Use the imported JSON IDL
      const idl = idlJson as Idl;

      // Create a dummy provider (we only need it for event parsing)
      const dummyProvider = new AnchorProvider(
        connection,
        { publicKey: programId } as any,
        { commitment: 'confirmed' }
      );

      this.program = new Program(idl, dummyProvider) as unknown as Program<ActionBox>;
      // Create EventParser with the program's full coder
      this.eventParser = new EventParser(programId, this.program.coder);
    } catch (error) {
      console.warn('Could not load IDL, using fallback event parsing:', error);
      // Fallback: eventParser will be null, we'll use manual parsing
      this.eventParser = null;
    }
  }

  /**
   * Get the last processed slot (for resuming after restart)
   */
  getLastProcessedSlot(): number | null {
    return this.lastProcessedSlot;
  }

  /**
   * Set the last processed slot
   */
  setLastProcessedSlot(slot: number): void {
    this.lastProcessedSlot = slot;
  }

  /**
   * Clear processed signatures (useful for testing or after a certain time)
   */
  clearProcessedSignatures(): void {
    this.processedSignatures.clear();
  }

  /**
   * Listen for ActionCreated events by polling recent transactions
   * Polls transactions from the last 5 minutes every 15 seconds
   */
  async listenForActions(
    onActionCreated: (event: StatelessActionEvent, signature: string) => Promise<void>,
    startSlot?: number
  ): Promise<void> {
    console.log('Starting Solana event listener with time-based polling...');
    console.log('Polling interval: 15 seconds');
    console.log('Time window: last 10 minutes');

    const POLL_INTERVAL_MS = 15 * 1000; // 15 seconds
    const TIME_WINDOW_MS = 10 * 60 * 1000; // 10 minutes (increased to catch more transactions)

    while (true) {
      try {
        const now = Date.now();
        const cutoffTime = now - TIME_WINDOW_MS;

        console.log(`Polling for transactions from the last 10 minutes (before ${new Date(cutoffTime).toISOString()})...`);

        // Get signatures for this program
        let before: string | undefined = undefined;
        let allSignatures: Array<{ signature: string; slot: number; blockTime: number | null | undefined }> = [];
        const maxSignatures = 1000;
        let processedCount = 0;

        // Collect all signatures within the time window
        while (true) {
          const signaturesToCheck = await this.connection.getSignaturesForAddress(
            this.programId,
            {
              limit: Math.min(100, maxSignatures - processedCount),
              before,
            }
          );

          if (signaturesToCheck.length === 0) {
            break;
          }

          // Filter signatures by block time
          for (const sigInfo of signaturesToCheck) {
            // If blockTime is null, we'll fetch the transaction to get the time
            // For now, include it and we'll filter later
            allSignatures.push({
              signature: sigInfo.signature,
              slot: sigInfo.slot,
              blockTime: sigInfo.blockTime,
            });
          }

          // Update before for next iteration
          before = signaturesToCheck[signaturesToCheck.length - 1].signature;
          processedCount += signaturesToCheck.length;

          // Stop if we've processed enough or reached the end
          if (processedCount >= maxSignatures || signaturesToCheck.length < 100) {
            break;
          }

          // If the oldest signature is too old, we can stop fetching more
          const oldestSig = signaturesToCheck[signaturesToCheck.length - 1];
          if (oldestSig.blockTime && oldestSig.blockTime * 1000 < cutoffTime) {
            break;
          }
        }

        // Process transactions that are within the time window and not already processed
        let processedInThisPoll = 0;

        for (const sigInfo of allSignatures) {
          // Skip if already processed
          if (this.processedSignatures.has(sigInfo.signature)) {
            continue;
          }

          // Check if transaction is within time window
          let shouldProcess = false;
          if (sigInfo.blockTime != null) {
            const txTime = sigInfo.blockTime * 1000; // Convert to milliseconds
            shouldProcess = txTime >= cutoffTime;
          } else {
            // If blockTime is null, fetch transaction to check
            // For efficiency, we'll process it and check the transaction time
            shouldProcess = true;
          }

          if (!shouldProcess) {
            continue;
          }

          try {
            const tx = await this.connection.getParsedTransaction(sigInfo.signature, {
              maxSupportedTransactionVersion: 0,
              commitment: 'confirmed',
            });

            if (tx && tx.blockTime) {
              const txTime = tx.blockTime * 1000;
              // Double-check time window with actual transaction time
              if (txTime < cutoffTime) {
                continue;
              }
            }

            if (tx && tx.meta && tx.meta.logMessages) {
              // Check if this transaction has "Program data:" log (indicates an event)
              const hasProgramData = tx.meta.logMessages.some(log => log.includes('Program data:'));
              if (hasProgramData) {
                console.log(`[DEBUG] Transaction ${sigInfo.signature.substring(0, 16)}... has Program data, parsing events...`);
              }

              const events = this.parseActionCreatedEvents(tx, sigInfo.signature);

              if (events.length > 0) {
                console.log(`\n🔔 New StatelessActionEvent(s) detected!`);
                console.log(`   Transaction: ${sigInfo.signature}`);
                console.log(`   Slot: ${sigInfo.slot}`);
                console.log(`   Events found: ${events.length}`);
              } else if (hasProgramData) {
                console.log(`[DEBUG] No StatelessActionEvent events found in transaction with Program data`);
              }

              for (const event of events) {
                await onActionCreated(event, sigInfo.signature);
                processedInThisPoll++;
              }
            }

            // Mark as processed
            this.processedSignatures.add(sigInfo.signature);
          } catch (error) {
            console.error(`Error processing transaction ${sigInfo.signature}:`, error);
          }
        }

        if (processedInThisPoll === 0 && allSignatures.length > 0) {
          // Only log if we checked transactions but found none (quiet polling)
          // New transactions are already logged above
        }

        // Clean up old processed signatures to keep memory usage reasonable
        // For now, we'll limit the set size to prevent unbounded growth
        // In production, you'd want a more sophisticated LRU cache with timestamps
        if (this.processedSignatures.size > 10000) {
          this.processedSignatures.clear();
          console.log('Cleared processed signatures cache (size limit reached)');
        }

        // Update last processed slot
        if (allSignatures.length > 0) {
          const latestSlot = Math.max(...allSignatures.map(s => s.slot));
          this.lastProcessedSlot = latestSlot;
        }

        // Wait before next poll (15 seconds)
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      } catch (error) {
        console.error('Error in event listener loop:', error);
        // Wait before retrying
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }
  }

  /**
   * Parse ActionCreated events from a transaction
   */
  private parseActionCreatedEvents(
    tx: ParsedTransactionWithMeta,
    signature: string
  ): StatelessActionEvent[] {
    const events: StatelessActionEvent[] = [];

    if (!tx.meta || !tx.meta.logMessages) {
      return events;
    }

    if (tx.meta.err) {
      return events;
    }

    // Use Anchor's event parser if available
    if (this.program && this.eventParser) {
      try {
        const parsedEvents = this.eventParser.parseLogs(tx.meta.logMessages);
        for (const event of parsedEvents) {
          if ((event.name === 'StatelessActionEvent' || event.name === 'statelessActionEvent') && event.data) {
            const data = event.data as any;
            events.push({
              actionId: BigInt(data.actionId?.toString() || '0'),
              signer: new PublicKey(data.signer),
              calldata: Buffer.from(data.calldata || []),
              nonce: BigInt(data.nonce?.toString() || '0'),
            });
          }
        }
        if (events.length > 0) {
          return events;
        }
      } catch (error) {
        // Silently fall back to manual parsing
      }
    }

    // Fallback: Parse logs manually
    const logMessages = tx.meta.logMessages;

    // StatelessActionEvent event discriminator: sha256("event:StatelessActionEvent")[0..8]
    // Value: [89, 42, 165, 27, 102, 101, 43, 224]
    const actionCreatedDiscriminator = new Uint8Array([89, 42, 165, 27, 102, 101, 43, 224]);

    for (let i = 0; i < logMessages.length; i++) {
      const log = logMessages[i];

      // Anchor events are logged as base64-encoded data
      // Format: "Program data: <base64>"
      if (log.includes('Program data:')) {
        try {
          // Extract base64 data
          const base64Match = log.match(/Program data: (.+)/);
          if (base64Match) {
            // Decode base64 (not bs58 - Anchor uses base64 for program data in logs)
            const eventData = Buffer.from(base64Match[1], 'base64');

            // Check if this matches ActionCreated event discriminator
            if (eventData.length >= 8) {
              const discriminator = eventData.slice(0, 8);
              const matches = discriminator.every((byte: number, idx: number) => byte === actionCreatedDiscriminator[idx]);

              if (matches) {
                const event = this.parseEventData(new Uint8Array(eventData), signature);
                if (event) {
                  events.push(event);
                }
              }
            }
          }
        } catch (error) {
          // Continue parsing other logs
          console.warn(`Error parsing log message: ${log.substring(0, 100)}`, error);
          continue;
        }
      }
    }

    return events;
  }

  /**
   * Parse event data from raw bytes
   * This is a simplified parser - in production you'd use Anchor's event parser
   */
  private parseEventData(data: Uint8Array, signature: string): StatelessActionEvent | null {
    try {
      // Anchor event format:
      // - 8 byte discriminator
      // - Event fields in order

      // For StatelessActionEvent: action_id (u64), signer (Pubkey 32 bytes), calldata (Vec<u8>), nonce (u64)
      // We need at least: 8 (discriminator) + 8 (action_id) + 32 (signer) + 4 (calldata length) + 8 (nonce) = 60 bytes minimum

      if (data.length < 60) {
        return null;
      }

      let offset = 8; // Skip discriminator

      // Read action_id (u64, little-endian)
      const actionIdBytes = data.slice(offset, offset + 8);
      const actionId = BigInt(actionIdBytes[0]) |
        (BigInt(actionIdBytes[1]) << 8n) |
        (BigInt(actionIdBytes[2]) << 16n) |
        (BigInt(actionIdBytes[3]) << 24n) |
        (BigInt(actionIdBytes[4]) << 32n) |
        (BigInt(actionIdBytes[5]) << 40n) |
        (BigInt(actionIdBytes[6]) << 48n) |
        (BigInt(actionIdBytes[7]) << 56n);
      offset += 8;

      // Read signer (32 bytes)
      const signerBytes = data.slice(offset, offset + 32);
      const signer = new PublicKey(signerBytes);
      offset += 32;

      // Read calldata length (u32, little-endian)
      const calldataLengthBytes = data.slice(offset, offset + 4);
      const calldataLength =
        calldataLengthBytes[0] |
        (calldataLengthBytes[1] << 8) |
        (calldataLengthBytes[2] << 16) |
        (calldataLengthBytes[3] << 24);
      offset += 4;

      // Read calldata
      const calldata = data.slice(offset, offset + calldataLength);
      offset += calldataLength;

      // Read nonce (u64, little-endian)
      const nonceBytes = data.slice(offset, offset + 8);
      const nonce = BigInt(nonceBytes[0]) |
        (BigInt(nonceBytes[1]) << 8n) |
        (BigInt(nonceBytes[2]) << 16n) |
        (BigInt(nonceBytes[3]) << 24n) |
        (BigInt(nonceBytes[4]) << 32n) |
        (BigInt(nonceBytes[5]) << 40n) |
        (BigInt(nonceBytes[6]) << 48n) |
        (BigInt(nonceBytes[7]) << 56n);

      return {
        actionId,
        signer,
        calldata,
        nonce,
      };
    } catch (error) {
      console.error('Error parsing event data:', error);
      return null;
    }
  }

  /**
   * Alternative method: Listen using webhooks or websockets (more efficient)
   * This uses onProgramAccountChange for real-time updates
   */
  async listenForActionsRealtime(
    onActionCreated: (event: StatelessActionEvent, signature: string) => Promise<void>
  ): Promise<() => void> {
    console.log('Starting real-time Solana event listener...');

    // Subscribe to program account changes
    const subscriptionId = this.connection.onProgramAccountChange(
      this.programId,
      async (accountInfo: any, context: any) => {
        // When accounts change, we need to fetch the transaction that caused the change
        // This is a simplified approach - in production you'd want to track transaction signatures
        console.log('Program account changed at slot:', context.slot);
      },
      'confirmed'
    );

    // Return unsubscribe function
    return () => {
      this.connection.removeProgramAccountChangeListener(subscriptionId);
    };
  }

  /**
   * Get recent ActionCreated events by querying transaction history
   */
  async getRecentActions(limit: number = 100): Promise<Array<{ event: StatelessActionEvent; signature: string }>> {
    const actions: Array<{ event: StatelessActionEvent; signature: string }> = [];

    try {
      const signatures = await this.connection.getSignaturesForAddress(
        this.programId,
        { limit }
      );

      for (const sigInfo of signatures) {
        try {
          const tx = await this.connection.getParsedTransaction(sigInfo.signature, {
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed',
          });

          if (tx && tx.meta && tx.meta.logMessages) {
            const events = this.parseActionCreatedEvents(tx, sigInfo.signature);

            for (const event of events) {
              actions.push({ event, signature: sigInfo.signature });
            }
          }
        } catch (error) {
          console.error(`Error fetching transaction ${sigInfo.signature}:`, error);
        }
      }
    } catch (error) {
      console.error('Error getting recent actions:', error);
    }

    return actions;
  }
}


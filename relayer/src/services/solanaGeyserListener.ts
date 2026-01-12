import { Connection, PublicKey, ParsedTransactionWithMeta } from '@solana/web3.js';
import { EventParser, Program, AnchorProvider, Idl } from '@coral-xyz/anchor';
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
 * Geyser-based Solana Listener Service
 * Uses WebSocket subscriptions for real-time event streaming
 * Falls back to polling if WebSocket connection fails
 */
export class SolanaGeyserListener {
  private connection: Connection;
  private programId: PublicKey;
  private eventParser: EventParser | null = null;
  private program: Program<ActionBox> | null = null;
  private processedSignatures: Set<string> = new Set();
  private lastProcessedSlot: number | null = null;

  // WebSocket subscription IDs
  private programAccountSubscriptionId: number | null = null;
  private actionCounterSubscriptionId: number | null = null;

  // Reconnection settings
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 10;
  private reconnectDelay: number = 5000; // 5 seconds

  // Control flags
  private isListening: boolean = false;
  private shouldReconnect: boolean = true;

  // Callback function
  private onActionCreatedCallback: ((event: StatelessActionEvent, signature: string) => Promise<void>) | null = null;

  constructor(connection: Connection, programId: PublicKey) {
    this.connection = connection;
    this.programId = programId;

    // Log connection details
    console.log(`🔌 Geyser Listener initialized`);
    console.log(`   RPC URL: ${connection.rpcEndpoint}`);
    console.log(`   Program ID: ${programId.toString()}`);

    // Initialize event parser
    try {
      const idl = idlJson as Idl;
      const dummyProvider = new AnchorProvider(
        connection,
        { publicKey: programId } as any,
        { commitment: 'confirmed' }
      );

      this.program = new Program(idl, dummyProvider) as unknown as Program<ActionBox>;
      this.eventParser = new EventParser(programId, this.program.coder);
      console.log('✅ Event parser initialized with IDL');
    } catch (error) {
      console.warn('⚠️  Could not load IDL, using fallback event parsing:', error);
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
   * Listen for ActionCreated events using Geyser WebSocket subscriptions
   * This provides real-time event streaming with low latency
   */
  async listenForActions(
    onActionCreated: (event: StatelessActionEvent, signature: string) => Promise<void>,
    startSlot?: number
  ): Promise<void> {
    if (this.isListening) {
      console.warn('Already listening for actions');
      return;
    }

    this.onActionCreatedCallback = onActionCreated;
    this.isListening = true;
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;

    console.log('🚀 Starting Solana Geyser listener with WebSocket subscriptions...');
    console.log(`   Program ID: ${this.programId.toString()}`);
    console.log(`   RPC Endpoint: ${this.connection.rpcEndpoint}`);

    // Test connection first
    try {
      const slot = await this.connection.getSlot('confirmed');
      console.log(`✅ Connection test successful. Current slot: ${slot}`);
    } catch (error: any) {
      console.error('❌ Connection test failed:', error.message);
      console.log('⚠️  Falling back to polling-based listener...');
      await this.fallbackToPolling(onActionCreated, startSlot);
      return;
    }

    // Set initial slot if provided
    if (startSlot !== undefined) {
      this.lastProcessedSlot = startSlot;
      console.log(`   Starting from slot: ${startSlot}`);
    } else {
      // Get current slot as starting point
      try {
        const currentSlot = await this.connection.getSlot('confirmed');
        this.lastProcessedSlot = currentSlot;
        console.log(`   Starting from current slot: ${currentSlot}`);
      } catch (error) {
        console.warn('⚠️  Could not get current slot, starting from latest');
      }
    }

    try {
      await this.subscribeToProgramAccountChanges();
      await this.subscribeToActionCounter();
      console.log('✅ All WebSocket subscriptions established');
    } catch (error: any) {
      console.error('❌ Failed to establish WebSocket subscriptions:', error.message);
      console.log('⚠️  Falling back to polling-based listener...');
      await this.fallbackToPolling(onActionCreated, startSlot);
      return;
    }

    // Handle connection errors and reconnect
    // Note: Connection object doesn't expose standard 'on' event emitter for errors
    // createConnection or underlying websocket might, but here we rely on method failures
    // this.connection.on('error', (error) => { ... });
  }

  /**
   * Subscribe to program account changes via WebSocket
   * This is the primary method for detecting ActionCreated events in real-time
   * When the program's accounts change, it likely means a new action was created
   */
  private async subscribeToProgramAccountChanges(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        console.log('📡 Subscribing to program account changes...');

        // Subscribe to program account changes
        // This fires whenever any account owned by the program changes
        this.programAccountSubscriptionId = this.connection.onProgramAccountChange(
          this.programId,
          async (accountInfo, context) => {
            // When accounts change, fetch recent transactions to find the new action
            console.log(`\n🔔 Program account changed at slot: ${context.slot}`);

            try {
              // Fetch recent transactions for this program
              const signatures = await this.connection.getSignaturesForAddress(
                this.programId,
                { limit: 10 }
              );

              // Process new transactions in reverse order (newest first)
              for (const sigInfo of signatures.reverse()) {
                if (this.processedSignatures.has(sigInfo.signature)) {
                  continue;
                }

                try {
                  const tx = await this.connection.getParsedTransaction(sigInfo.signature, {
                    maxSupportedTransactionVersion: 0,
                    commitment: 'confirmed',
                  });

                  if (tx && tx.meta && tx.meta.logMessages) {
                    const events = this.parseActionCreatedEvents(tx, sigInfo.signature);

                    if (events.length > 0) {
                      console.log(`✅ Found ${events.length} StatelessActionEvent(s) from account change`);

                      for (const event of events) {
                        if (this.onActionCreatedCallback) {
                          await this.onActionCreatedCallback(event, sigInfo.signature);
                        }
                        this.processedSignatures.add(sigInfo.signature);
                      }
                    }
                  }

                  // Update last processed slot
                  this.lastProcessedSlot = sigInfo.slot;
                } catch (error) {
                  console.error(`Error processing transaction ${sigInfo.signature}:`, error);
                }
              }
            } catch (error) {
              console.error('Error fetching transactions from account change:', error);
            }
          },
          'confirmed'
        );

        console.log('✅ Successfully subscribed to program account changes');
        resolve();
      } catch (error) {
        console.error('❌ Failed to subscribe to program account changes:', error);
        reject(error);
      }
    });
  }

  /**
   * Subscribe to action counter account changes as a backup method
   * This helps catch any events that might be missed by program account subscription
   */
  private async subscribeToActionCounter(): Promise<void> {
    return new Promise((resolve) => {
      try {
        console.log('📡 Subscribing to action counter account changes (backup)...');

        // Find the action counter PDA
        const [actionCounterPDA] = PublicKey.findProgramAddressSync(
          [Buffer.from('action_counter')],
          this.programId
        );

        // Subscribe to account changes for the action counter
        // When this account changes, a new action was likely created
        this.actionCounterSubscriptionId = this.connection.onAccountChange(
          actionCounterPDA,
          async (accountInfo, context) => {
            console.log(`\n📊 Action counter account changed at slot: ${context.slot}`);

            // Fetch recent transactions for this program
            try {
              const signatures = await this.connection.getSignaturesForAddress(
                this.programId,
                { limit: 10 }
              );

              // Process new transactions in reverse order (newest first)
              for (const sigInfo of signatures.reverse()) {
                if (this.processedSignatures.has(sigInfo.signature)) {
                  continue;
                }

                try {
                  const tx = await this.connection.getParsedTransaction(sigInfo.signature, {
                    maxSupportedTransactionVersion: 0,
                    commitment: 'confirmed',
                  });

                  if (tx && tx.meta && tx.meta.logMessages) {
                    const events = this.parseActionCreatedEvents(tx, sigInfo.signature);

                    if (events.length > 0) {
                      console.log(`✅ Found ${events.length} StatelessActionEvent(s) from action counter change`);

                      for (const event of events) {
                        if (this.onActionCreatedCallback) {
                          await this.onActionCreatedCallback(event, sigInfo.signature);
                        }
                        this.processedSignatures.add(sigInfo.signature);
                      }
                    }
                  }

                  this.lastProcessedSlot = sigInfo.slot;
                } catch (error) {
                  console.error(`Error processing transaction ${sigInfo.signature}:`, error);
                }
              }
            } catch (error) {
              console.error('Error fetching transactions from account change:', error);
            }
          },
          'confirmed'
        );

        console.log('✅ Successfully subscribed to action counter account changes');
        resolve();
      } catch (error) {
        console.error('❌ Failed to subscribe to action counter account changes:', error);
        // Don't reject - this is a backup method
        resolve();
      }
    });
  }

  /**
   * Handle reconnection logic
   */
  private async handleReconnection(
    onActionCreated: (event: StatelessActionEvent, signature: string) => Promise<void>,
    startSlot?: number
  ): Promise<void> {
    if (!this.shouldReconnect) {
      return;
    }

    this.reconnectAttempts++;

    if (this.reconnectAttempts > this.maxReconnectAttempts) {
      console.error(`❌ Max reconnection attempts (${this.maxReconnectAttempts}) reached. Falling back to polling...`);
      await this.fallbackToPolling(onActionCreated, startSlot);
      return;
    }

    console.log(`🔄 Reconnecting... (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

    // Unsubscribe from current subscriptions
    this.unsubscribe();

    // Wait before reconnecting
    await new Promise(resolve => setTimeout(resolve, this.reconnectDelay));

    // Reconnect
    try {
      await this.subscribeToProgramAccountChanges();
      await this.subscribeToActionCounter();
      this.reconnectAttempts = 0; // Reset on successful reconnection
      console.log('✅ Successfully reconnected');
    } catch (error) {
      console.error('❌ Reconnection failed:', error);
      await this.handleReconnection(onActionCreated, startSlot);
    }
  }

  /**
   * Fallback to polling-based listener if WebSocket fails
   */
  private async fallbackToPolling(
    onActionCreated: (event: StatelessActionEvent, signature: string) => Promise<void>,
    startSlot?: number
  ): Promise<void> {
    console.log('🔄 Starting polling-based listener...');

    const POLL_INTERVAL_MS = 15 * 1000; // 15 seconds
    const TIME_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

    while (this.isListening) {
      try {
        const now = Date.now();
        const cutoffTime = now - TIME_WINDOW_MS;

        // Get recent signatures
        const signatures = await this.connection.getSignaturesForAddress(
          this.programId,
          { limit: 100 }
        );

        for (const sigInfo of signatures) {
          if (this.processedSignatures.has(sigInfo.signature)) {
            continue;
          }

          // Check time window
          if (sigInfo.blockTime && sigInfo.blockTime * 1000 < cutoffTime) {
            continue;
          }

          try {
            const tx = await this.connection.getParsedTransaction(sigInfo.signature, {
              maxSupportedTransactionVersion: 0,
              commitment: 'confirmed',
            });

            if (tx) {
              const events = this.parseActionCreatedEvents(tx, sigInfo.signature);

              if (events.length > 0) {
                for (const event of events) {
                  await onActionCreated(event, sigInfo.signature);
                  this.processedSignatures.add(sigInfo.signature);
                }
              }
            }

            this.lastProcessedSlot = sigInfo.slot;
          } catch (error) {
            console.error(`Error processing transaction ${sigInfo.signature}:`, error);
          }
        }

        // Wait before next poll
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      } catch (error) {
        console.error('Error in polling loop:', error);
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }
  }

  /**
   * Unsubscribe from all WebSocket subscriptions
   */
  private unsubscribe(): void {
    if (this.programAccountSubscriptionId !== null) {
      try {
        this.connection.removeProgramAccountChangeListener(this.programAccountSubscriptionId);
        this.programAccountSubscriptionId = null;
      } catch (error) {
        console.warn('Error removing program account subscription:', error);
      }
    }

    if (this.actionCounterSubscriptionId !== null) {
      try {
        this.connection.removeAccountChangeListener(this.actionCounterSubscriptionId);
        this.actionCounterSubscriptionId = null;
      } catch (error) {
        console.warn('Error removing action counter subscription:', error);
      }
    }
  }

  /**
   * Stop listening for events
   */
  stop(): void {
    console.log('🛑 Stopping Geyser listener...');
    this.isListening = false;
    this.shouldReconnect = false;
    this.unsubscribe();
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

      if (log.includes('Program data:')) {
        try {
          const base64Match = log.match(/Program data: (.+)/);
          if (base64Match) {
            const eventData = Buffer.from(base64Match[1], 'base64');

            if (eventData.length >= 8) {
              const discriminator = eventData.slice(0, 8);
              const matches = discriminator.every((byte: number, idx: number) =>
                byte === actionCreatedDiscriminator[idx]
              );

              if (matches) {
                const event = this.parseEventData(new Uint8Array(eventData), signature);
                if (event) {
                  events.push(event);
                }
              }
            }
          }
        } catch (error) {
          continue;
        }
      }
    }

    return events;
  }

  /**
   * Parse event data from raw bytes
   */
  private parseEventData(data: Uint8Array, signature: string): StatelessActionEvent | null {
    try {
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
}


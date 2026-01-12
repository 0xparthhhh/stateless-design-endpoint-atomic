#!/usr/bin/env node

/**
 * Relayer Service
 * 
 * Monitors Solana for ActionCreated events and relays them through SCW on Base.
 * 
 * Flow:
 * 1. User signs calldata on Solana and creates an action
 * 2. Relayer detects the ActionCreated event
 * 3. Relayer creates SCW for the user on Base if it doesn't exist
 * 4. Relayer registers SCW in SafeRegistry
 * 5. Relayer relays the calldata through the SCW
 */

import * as dotenv from 'dotenv';
import { Connection, PublicKey } from '@solana/web3.js';
import { loadConfig } from './config/config';
import { SolanaListener, StatelessActionEvent } from './services/solanaListener';
import { SolanaGeyserListener } from './services/solanaGeyserListener';
import { ActionProcessor } from './services/actionProcessor';
import { CubistExecutorService } from '../services/cubistExecutor.js';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Get __dirname equivalent for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from the project root .env file
dotenv.config({ path: resolve(__dirname, '../../.env') });

/**
 * Main relayer service
 */
class RelayerService {
  private config: ReturnType<typeof loadConfig>;
  private solanaConnection: Connection;
  private solanaListener: SolanaListener | SolanaGeyserListener;
  private actionProcessor: ActionProcessor;
  private isRunning: boolean = false;

  constructor() {
    // Load configuration
    this.config = loadConfig();

    // Initialize Solana connection
    // If WebSocket URL is provided, use it for WebSocket connections
    // The HTTP RPC URL is still needed for regular API calls
    if (this.config.solanaWebSocketUrl) {
      console.log(`🔌 WebSocket endpoint configured: ${this.config.solanaWebSocketUrl}`);
      this.solanaConnection = new Connection(
        this.config.solanaRpcUrl,
        {
          commitment: 'confirmed',
          wsEndpoint: this.config.solanaWebSocketUrl
        }
      );
    } else {
      console.log(`⚠️  No WebSocket URL provided, using default WebSocket endpoint`);
      this.solanaConnection = new Connection(
        this.config.solanaRpcUrl,
        'confirmed'
      );
    }

    // Initialize Solana listener (Geyser or polling-based)
    const programId = new PublicKey(this.config.actionBoxProgramId);
    if (this.config.useGeyser) {
      this.solanaListener = new SolanaGeyserListener(this.solanaConnection, programId);
      console.log('✅ Using Geyser-based listener (WebSocket subscriptions)');
    } else {
      this.solanaListener = new SolanaListener(this.solanaConnection, programId);
      console.log('✅ Using polling-based listener');
    }

    // Initialize action processor
    this.actionProcessor = new ActionProcessor(
      this.config.evmRpcUrl,
      this.config.chainId
    );

    // Initialize Cubist executor service
    CubistExecutorService.initialize(
      this.config.evmRpcUrl,
      this.config.cubistPolicyKeyId,
      this.config.cubistPolicyName
    );

    console.log('Relayer service initialized');
    console.log(`EVM RPC URL: ${this.config.evmRpcUrl}`);
    if (this.config.chainId) {
      console.log(`Chain ID: ${this.config.chainId}`);
    }
    if (this.config.cubistPolicyKeyId) {
      console.log(`Cubist Policy Key ID: ${this.config.cubistPolicyKeyId}`);
    }
    console.log(`Cubist Policy Name: ${this.config.cubistPolicyName}`);
    console.log(`Action Box Program: ${this.config.actionBoxProgramId}`);
    if (this.config.useGeyser && this.config.solanaWebSocketUrl) {
      console.log(`WebSocket URL: ${this.config.solanaWebSocketUrl}`);
    }
  }

  /**
   * Start the relayer service
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      console.warn('Relayer is already running');
      return;
    }

    this.isRunning = true;
    console.log('Starting relayer service...');

    // Handle graceful shutdown
    process.on('SIGINT', () => this.stop());
    process.on('SIGTERM', () => this.stop());

    // Start listening for actions
    await this.startListening();
  }

  /**
   * Start listening for Solana actions
   */
  private async startListening(): Promise<void> {
    const startSlot = this.config.startBlock === 'latest'
      ? undefined
      : typeof this.config.startBlock === 'number'
        ? this.config.startBlock
        : undefined;

    // Start the listener
    await this.solanaListener.listenForActions(
      async (event: StatelessActionEvent, signature: string) => {
        await this.handleActionCreated(event, signature);
      },
      startSlot
    );
  }

  /**
   * Handle an ActionCreated event
   */
  private async handleActionCreated(
    event: StatelessActionEvent,
    signature: string
  ): Promise<void> {
    try {
      console.log(`\n=== Processing Action ${event.actionId} ===`);
      console.log(`Transaction: ${signature}`);
      console.log(`Solana signer: ${event.signer.toBase58()}`);
      console.log(`Nonce: ${event.nonce}`);

      // Process the action (create SCW, register, relay)
      const result = await this.actionProcessor.processAction(event, signature);

      console.log(`✅ Action ${event.actionId} processed successfully`);
      console.log(`   EVM Address: ${result.evmAddress}`);
      console.log(`   TX Hash: ${result.txHash}`);
    } catch (error) {
      console.error(`❌ Error processing action ${event.actionId}:`, error);

      // Log error but continue processing other actions
      // In production, you might want to implement retry logic or dead letter queue
    }
  }

  /**
   * Stop the relayer service
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    console.log('\nStopping relayer service...');
    this.isRunning = false;

    // Stop the listener if it's a Geyser listener
    if (this.solanaListener instanceof SolanaGeyserListener) {
      this.solanaListener.stop();
    }

    // Save last processed slot for resuming
    const lastSlot = this.solanaListener.getLastProcessedSlot();
    if (lastSlot) {
      console.log(`Last processed slot: ${lastSlot}`);
      // In production, you'd save this to a database or file
    }

    process.exit(0);
  }
}

// Start the relayer if this file is run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const relayer = new RelayerService();
  relayer.start().catch((error) => {
    console.error('Fatal error starting relayer:', error);
    process.exit(1);
  });
}

export { RelayerService };


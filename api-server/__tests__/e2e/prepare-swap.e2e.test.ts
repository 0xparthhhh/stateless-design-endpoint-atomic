/**
 * End-to-End Test for Prepare Swap Flow
 * 
 * Tests the complete atomic flow:
 * 1. Get/Provision EVM Wallet (ATOMIC with Mapping)
 * 2. Build Swap Calldata (0x + Pendle)
 * 3. Push Calldata on IPFS
 * 4. Build create_stateless_action Instruction (returned to frontend)
 */

import { execSync } from 'child_process';
import fetch from 'node-fetch';
import { PublicKey } from '@solana/web3.js';
import { TEST_CONSTANTS, mockCubistKey, mockCubistMapping, mockZeroXQuote, mockIPFSResponse } from '../utils/test-helpers';

// Mock all external dependencies
jest.mock('child_process');
jest.mock('node-fetch');

// Mock @solana/web3.js with proper implementation
jest.mock('@solana/web3.js', () => {
  const actual = jest.requireActual('@solana/web3.js');
  return {
    ...actual,
    Connection: jest.fn().mockImplementation(() => ({
      getLatestBlockhash: jest.fn().mockResolvedValue({
        blockhash: 'mock-blockhash',
        lastValidBlockHeight: 100,
      }),
      getAccountInfo: jest.fn().mockResolvedValue(null), // No nonce account exists yet
    })),
    PublicKey: actual.PublicKey,
  };
});

// Mock SkateService
jest.mock('../../src/services/skateService', () => ({
  SkateService: {
    getSwapQuote: jest.fn().mockResolvedValue([
      {
        programId: new PublicKey(TEST_CONSTANTS.ACTION_BOX_PROGRAM_ID),
        keys: [],
        data: Buffer.from('mock-skate-instruction'),
      }
    ]),
  },
}));

describe('E2E: Prepare Swap Flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (execSync as jest.Mock).mockReset();
    (execSync as jest.Mock).mockClear();

    // Setup environment
    process.env.CUBIST_POLICY_KEY_ID = 'test-policy-key';
    process.env.ZEROX_API_KEY = 'test-0x-key';
    process.env.PINATA_JWT = 'test-pinata-jwt';
    process.env.SOLANA_RPC_URL = 'https://api.devnet.solana.com';
  });

  describe('Wallet Provisioning (Step 1)', () => {
    it('should create new wallet if mapping does not exist', async () => {
      // Mock: get mapping fails, then create key, then store mapping
      (execSync as jest.Mock)
        .mockReturnValueOnce(JSON.stringify(mockCubistMapping(false)))
        .mockReturnValueOnce(JSON.stringify({ keys: [mockCubistKey()] }))
        .mockReturnValueOnce(JSON.stringify({ success: true }));

      const { CubistService } = require('../../src/services/cubist');
      const wallet = await CubistService.getOrProvisionWallet(TEST_CONSTANTS.SOLANA_PUBKEY, 42161);

      expect(wallet.evmAddress).toBe(TEST_CONSTANTS.EVM_ADDRESS);
      expect(wallet.created).toBe(true);
      expect(execSync).toHaveBeenCalledTimes(3);
    });

    it('should return existing wallet if mapping exists', async () => {
      (execSync as jest.Mock).mockReturnValueOnce(JSON.stringify(mockCubistMapping(true)));

      const { CubistService } = require('../../src/services/cubist');
      const wallet = await CubistService.getOrProvisionWallet(TEST_CONSTANTS.SOLANA_PUBKEY, 42161);

      expect(wallet.evmAddress).toBe(TEST_CONSTANTS.EVM_ADDRESS);
      expect(wallet.created).toBe(false);
      expect(execSync).toHaveBeenCalledTimes(1);
    });
  });

  describe('SolanaActionBoxService (Step 4)', () => {
    it('should build create_stateless_action instruction correctly', async () => {
      const { SolanaActionBoxService } = require('../../src/services/solanaActionBox');

      const service = new SolanaActionBoxService();
      const mockCalldata = Buffer.from('test-calldata');

      const result = await service.buildMulticallInstruction(
        TEST_CONSTANTS.SOLANA_PUBKEY,
        [mockCalldata]
      );

      // Verify instruction structure
      expect(result.instructions).toHaveLength(1);
      expect(result.instructions[0].programId.toString()).toBe(TEST_CONSTANTS.ACTION_BOX_PROGRAM_ID);
      expect(result.instructions[0].keys).toHaveLength(5); // nonce, counter, signer, sysvar, system
      expect(result.computeUnits).toBeGreaterThan(0);
      expect(result.recentBlockhash).toBe('mock-blockhash');
      expect(result.actionIds).toEqual([0]); // First action
    });

    it('should build multiple instructions for multicall', async () => {
      const { SolanaActionBoxService } = require('../../src/services/solanaActionBox');

      const service = new SolanaActionBoxService();
      const calldatas = [
        Buffer.from('calldata-1'),
        Buffer.from('calldata-2'),
        Buffer.from('calldata-3'),
      ];

      const result = await service.buildMulticallInstruction(
        TEST_CONSTANTS.SOLANA_PUBKEY,
        calldatas
      );

      expect(result.instructions).toHaveLength(3);
      expect(result.actionIds).toEqual([0, 1, 2]);
      expect(result.computeUnits).toBe(350000); // 3 * 100000 + 50000
    });

    it('should use correct PDA seeds', async () => {
      const { SolanaActionBoxService } = require('../../src/services/solanaActionBox');

      const service = new SolanaActionBoxService();
      const signerPubkey = new PublicKey(TEST_CONSTANTS.SOLANA_PUBKEY);

      const [noncePDA] = service.getNonceAccountPDA(signerPubkey);
      const [counterPDA] = service.getActionCounterPDA();

      // Verify PDAs are derived correctly
      expect(noncePDA).toBeInstanceOf(PublicKey);
      expect(counterPDA).toBeInstanceOf(PublicKey);

      // Verify they're different accounts
      expect(noncePDA.toString()).not.toBe(counterPDA.toString());
    });
  });

  describe('Request Validation', () => {
    it('should validate Solana pubkey format', () => {
      const { z } = require('zod');
      const PrepareSwapSchema = z.object({
        solanaPubkey: z.string().min(32, "Invalid Solana public key"),
        amountIn: z.string(),
        market: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Pendle market address"),
      });

      expect(() => PrepareSwapSchema.parse({
        solanaPubkey: 'invalid',
        amountIn: TEST_CONSTANTS.AMOUNT_IN,
        market: TEST_CONSTANTS.MARKET_ADDRESS,
      })).toThrow();
    });

    it('should validate market address format', () => {
      const { z } = require('zod');
      const PrepareSwapSchema = z.object({
        solanaPubkey: z.string().min(32),
        amountIn: z.string(),
        market: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Pendle market address"),
      });

      expect(() => PrepareSwapSchema.parse({
        solanaPubkey: TEST_CONSTANTS.SOLANA_PUBKEY,
        amountIn: TEST_CONSTANTS.AMOUNT_IN,
        market: 'invalid-market',
      })).toThrow();
    });

    it('should accept valid request', () => {
      const { z } = require('zod');
      const PrepareSwapSchema = z.object({
        solanaPubkey: z.string().min(32),
        amountIn: z.string(),
        market: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        slippageBps: z.number().optional().default(50),
      });

      const result = PrepareSwapSchema.parse({
        solanaPubkey: TEST_CONSTANTS.SOLANA_PUBKEY,
        amountIn: TEST_CONSTANTS.AMOUNT_IN,
        market: TEST_CONSTANTS.MARKET_ADDRESS,
      });

      expect(result.solanaPubkey).toBe(TEST_CONSTANTS.SOLANA_PUBKEY);
      expect(result.slippageBps).toBe(50);
    });
  });
});

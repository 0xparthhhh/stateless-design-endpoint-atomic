/**
 * Integration Tests for Swap Flow
 * Tests the interaction between services without mocking
 */

import { SwapCalldataBuilder } from '../../src/lib/swapCalldataBuilder';
import { ActionEncoderService } from '../../src/services/actionEncoder';
import { IPFSService } from '../../src/services/ipfs';

// Mock node-fetch for ZeroX service
jest.mock('node-fetch', () => jest.fn());

// Mock @solana/web3.js
jest.mock('@solana/web3.js', () => {
  const actual = jest.requireActual('@solana/web3.js');
  return {
    ...actual,
    Connection: jest.fn().mockImplementation(() => ({
      getLatestBlockhash: jest.fn().mockResolvedValue({
        blockhash: 'mock-blockhash',
        lastValidBlockHeight: 100,
      }),
      getAccountInfo: jest.fn().mockResolvedValue(null),
    })),
    PublicKey: actual.PublicKey,
  };
});

describe('Integration: Swap Flow Services', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ZEROX_API_KEY = 'test-api-key';
  });

  describe('SwapCalldataBuilder + ActionEncoder', () => {
    it('should build and encode swap calldata correctly', async () => {
      const { TEST_CONSTANTS } = require('../utils/test-helpers');
      const fetch = require('node-fetch');

      // Mock 0x API response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          transaction: {
            to: '0x1234567890abcdef1234567890abcdef12345678',
            data: '0xabcdef123456',
            value: '0',
          },
          buyAmount: '950000',
        }),
      });

      const swapCalldata = await SwapCalldataBuilder.buildUSDTToPTSwap(
        TEST_CONSTANTS.EVM_ADDRESS,
        TEST_CONSTANTS.AMOUNT_IN,
        TEST_CONSTANTS.MARKET_ADDRESS,
        50,
        'arbitrum_mainnet'
      );

      expect(swapCalldata).toHaveProperty('zeroXSwap');
      expect(swapCalldata).toHaveProperty('pendleApproval');
      expect(swapCalldata).toHaveProperty('pendleSwap');
      expect(swapCalldata.zeroXSwap.calldata).toBe('0xabcdef123456');
      expect(swapCalldata.zeroXSwap.router).toBe('0x1234567890abcdef1234567890abcdef12345678');

      // Encode the actions
      const encoded0x = ActionEncoderService.encodeAction(
        ActionEncoderService.ActionType.EXECUTE,
        swapCalldata.zeroXSwap.router,
        0n,
        swapCalldata.zeroXSwap.calldata
      );

      expect(encoded0x).toBeInstanceOf(Buffer);
      expect(encoded0x.length).toBeGreaterThan(0);
    });
  });

  describe('ActionEncoder + IPFS', () => {
    it('should encode action and upload to IPFS', async () => {
      const fetch = require('node-fetch');
      const mockCalldata = '0xabcdef123456';
      const mockTarget = '0x1234567890abcdef1234567890abcdef12345678';

      // Encode action
      const encoded = ActionEncoderService.encodeAction(
        ActionEncoderService.ActionType.EXECUTE,
        mockTarget,
        0n,
        mockCalldata
      );

      expect(encoded).toBeInstanceOf(Buffer);
      expect(encoded.length).toBeGreaterThan(0);

      // Mock IPFS upload response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ IpfsHash: 'QmTestHash' }),
      });

      process.env.PINATA_JWT = 'test-jwt';
      const ipfsHash = await IPFSService.uploadToIPFS(encoded);

      expect(ipfsHash).toBe('QmTestHash');
    });
  });

  describe('ActionEncoder + SolanaActionBoxService', () => {
    it('should encode action and build Solana instruction', async () => {
      const { TEST_CONSTANTS } = require('../utils/test-helpers');
      const { SolanaActionBoxService } = require('../../src/services/solanaActionBox');

      const mockCalldata = '0xabcdef123456';
      const mockTarget = '0x1234567890abcdef1234567890abcdef12345678';

      // Encode action
      const encoded = ActionEncoderService.encodeAction(
        ActionEncoderService.ActionType.EXECUTE,
        mockTarget,
        0n,
        mockCalldata
      );

      // Build Solana instruction
      const service = new SolanaActionBoxService();
      const result = await service.buildMulticallInstruction(
        TEST_CONSTANTS.SOLANA_PUBKEY,
        [encoded]
      );

      // Verify result
      expect(result.instructions).toHaveLength(1);
      expect(result.instructions[0].programId.toString()).toBe(TEST_CONSTANTS.ACTION_BOX_PROGRAM_ID);
      expect(result.computeUnits).toBe(150000); // 1 * 100000 + 50000
      expect(result.recentBlockhash).toBe('mock-blockhash');
    });
  });
});

import { ZeroXService } from '../../src/services/zeroX';
import fetch from 'node-fetch';

// Mock node-fetch
jest.mock('node-fetch', () => jest.fn());

describe('ZeroXService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ZEROX_API_KEY = 'test-api-key';
  });

  describe('getSwapCalldata', () => {
    it('should fetch swap calldata from 0x API successfully', async () => {
      const mockQuote = {
        transaction: {
          to: '0x1234567890abcdef',
          data: '0xabcdef',
          value: '0',
          gas: '100000',
        },
        buyAmount: '1000000',
        sellAmount: '1000000',
      };

      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue(mockQuote),
      };

      (fetch as unknown as jest.Mock).mockResolvedValue(mockResponse);

      const result = await ZeroXService.getSwapCalldata(
        '0xUSDT',
        '0xsUSDAI',
        '1000000',
        '0xRecipient',
        'arbitrum_mainnet'
      );

      expect(result.calldata).toBe('0xabcdef');
      expect(result.router).toBe('0x1234567890abcdef');
      expect(result.buyAmount).toBe('1000000');
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/swap/permit2/quote'),
        expect.objectContaining({
          headers: expect.objectContaining({
            '0x-api-key': 'test-api-key',
          }),
        })
      );
    });

    it('should throw error if 0x API returns error', async () => {
      const mockResponse = {
        ok: false,
        status: 400,
        text: jest.fn().mockResolvedValue('Invalid token address'),
      };

      (fetch as unknown as jest.Mock).mockResolvedValue(mockResponse);

      await expect(
        ZeroXService.getSwapCalldata(
          '0xInvalid',
          '0xsUSDAI',
          '1000000',
          '0xRecipient'
        )
      ).rejects.toThrow('0x API error');
    });

    it('should throw error if transaction data is missing', async () => {
      const mockQuote = {
        buyAmount: '1000000',
        // Missing transaction field
      };

      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue(mockQuote),
      };

      (fetch as unknown as jest.Mock).mockResolvedValue(mockResponse);

      await expect(
        ZeroXService.getSwapCalldata(
          '0xUSDT',
          '0xsUSDAI',
          '1000000',
          '0xRecipient'
        )
      ).rejects.toThrow('missing transaction data');
    });
  });
});


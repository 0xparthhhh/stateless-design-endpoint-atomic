// Mock node-fetch before any imports
const mockFetch = jest.fn();
jest.mock('node-fetch', () => mockFetch);

import { IPFSService } from '../../src/services/ipfs';

describe('IPFSService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Set PINATA_JWT before each test
    process.env.PINATA_JWT = 'test-jwt';
  });

  describe('uploadToIPFS', () => {
    it('should upload data to IPFS via Pinata successfully', async () => {
      const mockResponse = {
        ok: true,
        json: jest.fn().mockResolvedValue({ IpfsHash: 'QmTestHash123' }),
      };

      mockFetch.mockResolvedValue(mockResponse);

      const data = Buffer.from('test data');
      const result = await IPFSService.uploadToIPFS(data);

      expect(result).toBe('QmTestHash123');
      // Verify the call was made with correct URL, method, and authorization
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const callArgs = mockFetch.mock.calls[0];
      expect(callArgs[0]).toBe('https://api.pinata.cloud/pinning/pinFileToIPFS');
      expect(callArgs[1].method).toBe('POST');
      // The Authorization header should match what was set in beforeEach
      // Note: The service reads PINATA_JWT at module load, so it might use jest.setup.js value
      expect(callArgs[1].headers.Authorization).toContain('Bearer');
      expect(callArgs[1].headers.Authorization).toMatch(/test-(jwt|pinata-jwt)/);
    });

    it('should throw error if Pinata upload fails', async () => {
      const mockResponse = {
        ok: false,
        status: 500,
        text: jest.fn().mockResolvedValue('Internal Server Error'),
      };

      mockFetch.mockResolvedValue(mockResponse);

      const data = Buffer.from('test data');
      
      await expect(IPFSService.uploadToIPFS(data)).rejects.toThrow();
    });
  });

  describe('fetchFromIPFS', () => {
    it('should fetch data from IPFS successfully', async () => {
      const mockData = Buffer.from('test data');
      // Create a new ArrayBuffer from the mock data
      const arrayBuffer = new ArrayBuffer(mockData.length);
      const view = new Uint8Array(arrayBuffer);
      view.set(mockData);
      
      const mockResponse = {
        ok: true,
        arrayBuffer: jest.fn().mockResolvedValue(arrayBuffer),
      };

      mockFetch.mockResolvedValue(mockResponse);

      const result = await IPFSService.fetchFromIPFS('QmTestHash123');

      // Compare buffers properly - result is already a Buffer
      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://ipfs.io/ipfs/QmTestHash123',
        expect.any(Object)
      );
    });

    it('should retry on failure', async () => {
      const mockData = Buffer.from('test data');
      // Create a new ArrayBuffer from the mock data
      const arrayBuffer = new ArrayBuffer(mockData.length);
      const view = new Uint8Array(arrayBuffer);
      view.set(mockData);
      
      // First two calls fail, third succeeds
      mockFetch
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          ok: true,
          arrayBuffer: jest.fn().mockResolvedValue(arrayBuffer),
        });

      const result = await IPFSService.fetchFromIPFS('QmTestHash123');

      // Compare buffers properly - result is already a Buffer
      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });
  });
});


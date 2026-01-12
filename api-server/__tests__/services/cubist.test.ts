import { CubistService } from '../../src/services/cubist';
import { execSync } from 'child_process';

// Mock child_process
jest.mock('child_process', () => ({
  execSync: jest.fn(),
}));

describe('CubistService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CUBIST_POLICY_KEY_ID = 'test-policy-key-id';
  });

  describe('createEVMKey', () => {
    it('should create an EVM key successfully', () => {
      const mockKey = {
        key_id: 'Key#0x1234567890abcdef',
        key_type: 'secp',
        material_id: '0x1234567890abcdef',
        metadata: { name: 'EVM_test' },
        purpose: 'signing',
      };

      (execSync as jest.Mock).mockReturnValue(JSON.stringify({ keys: [mockKey] }));

      const result = CubistService.createEVMKey('test-identifier');

      expect(result).toEqual(mockKey);
      expect(execSync).toHaveBeenCalledWith(
        expect.stringContaining('cs key create'),
        { encoding: 'utf-8' }
      );
    });

    it('should throw error if no keys returned', () => {
      (execSync as jest.Mock).mockReturnValue(JSON.stringify({ keys: [] }));

      expect(() => CubistService.createEVMKey('test')).toThrow('No keys returned from CubeSigner');
    });
  });

  describe('getOrProvisionWallet', () => {
    beforeEach(() => {
      process.env.CUBIST_POLICY_KEY_ID = 'test-policy-key-id';
    });

    it('should return existing wallet if mapping exists', async () => {
      const mockMapping = {
        success: true,
        default_address: '0x1234567890abcdef',
        chain_mappings: { 42161: '0x1234567890abcdef' },
      };

      (execSync as jest.Mock).mockReturnValueOnce(JSON.stringify(mockMapping));

      const result = await CubistService.getOrProvisionWallet('test-solana-pubkey', 42161);

      expect(result.evmAddress).toBe('0x1234567890abcdef');
      expect(result.keyId).toBe('Key#0x1234567890abcdef');
    });

    it('should create new wallet if mapping does not exist', async () => {
      // First call fails (mapping not found) - invokePolicy throws error
      (execSync as jest.Mock).mockImplementationOnce(() => {
        throw new Error('Mapping not found');
      });

      // Second call creates key
      const mockKey = {
        key_id: 'Key#0xabcdef',
        key_type: 'secp',
        material_id: '0xabcdef',
        metadata: { name: 'EVM_test' },
        purpose: 'signing',
      };
      (execSync as jest.Mock).mockReturnValueOnce(JSON.stringify({ keys: [mockKey] }));

      // Third call stores mapping (may succeed or fail, but key is created)
      (execSync as jest.Mock).mockReturnValueOnce(JSON.stringify({ success: true }));

      const result = await CubistService.getOrProvisionWallet('test-solana-pubkey', 42161);

      expect(result.evmAddress).toBe('0xabcdef');
      expect(result.keyId).toBe('Key#0xabcdef');
    });

    it('should throw error if CUBIST_POLICY_KEY_ID is not set', async () => {
      delete process.env.CUBIST_POLICY_KEY_ID;

      await expect(
        CubistService.getOrProvisionWallet('test-solana-pubkey', 42161)
      ).rejects.toThrow('CUBIST_POLICY_KEY_ID not set');
    });
  });

  describe('signSolanaTransaction', () => {
    it('should sign Solana transaction successfully', () => {
      const mockSignature = {
        signature: '0x1234567890abcdef',
      };

      (execSync as jest.Mock).mockReturnValue(JSON.stringify(mockSignature));

      const result = CubistService.signSolanaTransaction(
        'Key#Solana_test',
        'base64-message'
      );

      expect(result).toBeDefined();
      expect(execSync).toHaveBeenCalledWith(
        expect.stringContaining('cs sign'),
        { encoding: 'utf-8' }
      );
    });
  });

  describe('signEVMTransaction', () => {
    it('should sign EVM transaction successfully', () => {
      const mockSignature = {
        signature: '0x1234567890abcdef',
      };

      (execSync as jest.Mock).mockReturnValue(JSON.stringify(mockSignature));

      const result = CubistService.signEVMTransaction(
        'Key#0x123',
        '0xabcdef'
      );

      expect(result).toBeDefined();
      expect(result).toContain('0x');
    });
  });
});


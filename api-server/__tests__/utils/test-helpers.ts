/**
 * Test Helpers
 * Utility functions for testing
 */

export const TEST_CONSTANTS = {
  SOLANA_PUBKEY: 'B4fiuy1rJgmbTrraeZpcEtGtFzmt2GVYr1XEoSY7HqqC',
  EVM_ADDRESS: '0x1234567890abcdef1234567890abcdef12345678',
  AMOUNT_IN: '1000000',
  MARKET_ADDRESS: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
  IPFS_HASH: 'QmTestHash123456789',
  SOLANA_TX: '5j7s8K9L0mN1oP2qR3sT4uV5wX6yZ7aB8cD9eF0gH1iJ2kL3mN4oP5qR6sT7uV8wX9yZ',
  ACTION_BOX_PROGRAM_ID: 'EubSRsDqV7eTPqGGCYDoD7pbNbANsTkLm1JF3RMpfEQP',
};

export function mockCubistKey() {
  return {
    key_id: `Key#${TEST_CONSTANTS.EVM_ADDRESS}`,
    key_type: 'secp',
    material_id: TEST_CONSTANTS.EVM_ADDRESS,
    metadata: { name: 'EVM_test' },
    purpose: 'signing',
  };
}

export function mockCubistMapping(exists: boolean = true) {
  if (exists) {
    return {
      success: true,
      default_address: TEST_CONSTANTS.EVM_ADDRESS,
      chain_mappings: { 42161: TEST_CONSTANTS.EVM_ADDRESS },
    };
  }
  return {
    success: false,
  };
}

export function mockZeroXQuote() {
  return {
    transaction: {
      to: '0x0xRouter',
      data: '0x0xCalldata',
      value: '0',
      gas: '100000',
    },
    buyAmount: '950000',
    sellAmount: '1000000',
  };
}

export function mockIPFSResponse(hash: string = TEST_CONSTANTS.IPFS_HASH) {
  return {
    ok: true,
    json: async () => ({ IpfsHash: hash }),
  };
}

export function mockSolanaTransaction() {
  return {
    meta: {
      logMessages: [
        'Program log: Action created - ID: 0, signer: test, nonce: 0',
        'Program data: base64encodedeventdata',
      ],
    },
    transaction: {
      message: {
        getAccountKeys: jest.fn().mockReturnValue({
          get: jest.fn().mockReturnValue({
            toString: () => TEST_CONSTANTS.SOLANA_PUBKEY,
          }),
        }),
      },
    },
  };
}


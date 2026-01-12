// Jest setup file
// This file runs before each test file

// Mock environment variables
process.env.ACTION_BOX_PROGRAM_ID = process.env.ACTION_BOX_PROGRAM_ID || 'GTEQasBR8MbygSp4GKLSVkmHDra54e26teLLFsfZ297y';
process.env.SOLANA_RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
process.env.CUBIST_POLICY_KEY_ID = process.env.CUBIST_POLICY_KEY_ID || 'test-policy-key-id';
process.env.CUBIST_POLICY_NAME = process.env.CUBIST_POLICY_NAME || 'skate_wallet_provisioner';
process.env.ZEROX_API_KEY = process.env.ZEROX_API_KEY || 'test-0x-api-key';
process.env.PINATA_JWT = process.env.PINATA_JWT || 'test-pinata-jwt';

// Increase timeout for integration tests
jest.setTimeout(30000);


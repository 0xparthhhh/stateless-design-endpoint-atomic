# API Server Tests

This directory contains comprehensive tests for the API server, covering unit tests, integration tests, and end-to-end tests.

## Test Structure

```
__tests__/
├── services/          # Unit tests for individual services
│   ├── cubist.test.ts
│   ├── ipfs.test.ts
│   └── zeroX.test.ts
├── integration/       # Integration tests for service interactions
│   └── swap-flow.integration.test.ts
└── e2e/              # End-to-end tests for complete flows
    └── execute-swap.e2e.test.ts
```

## Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run with coverage
npm run test:coverage

# Run only E2E tests
npm run test:e2e
```

## Test Coverage

### Unit Tests
- **CubistService**: Tests for wallet provisioning, key creation, and signing
- **IPFSService**: Tests for IPFS upload and fetch operations
- **ZeroXService**: Tests for 0x API integration and swap calldata fetching

### Integration Tests
- **Swap Flow**: Tests interaction between SwapCalldataBuilder, ActionEncoder, and IPFSService
- **Service Chain**: Tests how services work together in the complete flow

### E2E Tests
- **Complete Flow**: Tests the entire execute-swap endpoint from request to response
- **Error Handling**: Tests error scenarios and edge cases
- **Request Validation**: Tests input validation and error responses

## Mocking Strategy

Tests use mocks for:
- **External APIs**: 0x API, Pinata IPFS
- **CLI Commands**: Cubist CubeSigner CLI
- **Blockchain**: Solana RPC, EVM RPC

## Writing New Tests

1. **Unit Tests**: Test individual functions/methods in isolation
2. **Integration Tests**: Test service interactions without full mocking
3. **E2E Tests**: Test complete flows with mocked external dependencies

## Test Data

Test data is defined in each test file. Common test values:
- Solana Pubkey: `B4fiuy1rJgmbTrraeZpcEtGtFzmt2GVYr1XEoSY7HqqC`
- EVM Address: `0x1234567890abcdef1234567890abcdef12345678`
- Market Address: `0xabcdefabcdefabcdefabcdefabcdefabcdefabcd`

## Environment Variables

Tests use mock environment variables defined in `jest.setup.js`. For actual API testing, set real environment variables.


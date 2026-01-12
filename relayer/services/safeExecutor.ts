import { ethers } from 'ethers';
import { createSafeClient, type SafeClient } from '@safe-global/sdk-starter-kit';
import { createWalletClient, createPublicClient, http, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
// Note: CHAIN_ID should be imported from the main project or defined here
const CHAIN_ID = 8453; // Base mainnet

const DEFAULT_APPROVAL_TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'; // USDC
const DEFAULT_APPROVAL_SPENDERS = [
  '0xA63D2717538834E553cbe811B04a17eC748D71FB',
  '0xd58b814C7Ce700f251722b5555e25aE0fa8169A1',
];
const ERC20_APPROVE_ABI = [
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value)',
] as const;
const APPROVAL_INTERFACE = new ethers.Interface(ERC20_APPROVE_ABI);
const MAX_UINT256 = ethers.MaxUint256;

import { SafeRegistryService } from './safeRegistry';
import { solanaAddressToBytes32 } from '../src/utils/solana';

/**
 * Service for executor to deploy and manage Safe wallets for Solana users
 */
interface ExecutorInitializeOptions {
  forceGasLimit?: bigint | number | string;
  approvalTokenAddress?: string;
  approvalSpenders?: string[];
}

export class SafeExecutorService {
  private static executorPrivateKey: `0x${string}` | null = null;
  private static executorAddress: string | null = null;
  private static rpcUrl: string;
  private static safeApiKey: string | undefined;
  private static forceGasLimit: bigint | null = null;
  private static approvalTokenAddress: string | null = null;
  private static approvalSpenders: string[] = [];
  private static approvalsInFlight: Map<string, Promise<void>> = new Map();

  /**
   * Initialize the executor service
   */
  static initialize(
    executorPrivateKey: string,
    rpcUrl?: string,
    safeApiKey?: string,
    options?: ExecutorInitializeOptions
  ): void {
    // Remove 0x prefix if present
    const cleanPrivateKey = executorPrivateKey.startsWith('0x') 
      ? executorPrivateKey.slice(2) 
      : executorPrivateKey;
    const privateKeyHex = `0x${cleanPrivateKey}` as `0x${string}`;

    const account = privateKeyToAccount(privateKeyHex);
    this.executorPrivateKey = privateKeyHex;
    this.executorAddress = account.address;
    this.rpcUrl = rpcUrl || process.env.BASE_RPC || 'https://mainnet.base.org';
    this.safeApiKey = safeApiKey || process.env.SAFE_API_KEY;

    const resolvedForceGasLimit = SafeExecutorService.resolveForceGasLimit(options?.forceGasLimit);
    if (resolvedForceGasLimit) {
      this.forceGasLimit = resolvedForceGasLimit;
      console.log(
        `SafeExecutorService: forcing Safe tx gas limit to ${this.forceGasLimit.toString()} (skipping estimation)`
      );
    } else {
      this.forceGasLimit = null;
    }

    const tokenAddressCandidate =
      options?.approvalTokenAddress ??
      process.env.USDC_ADDRESS ??
      process.env.USDC_TOKEN_ADDRESS ??
      DEFAULT_APPROVAL_TOKEN;
    this.approvalTokenAddress = this.normalizeAddress(tokenAddressCandidate);

    const spenderCandidates =
      options?.approvalSpenders ??
      (process.env.OPTION_BOOK_ADDRESSES
        ? process.env.OPTION_BOOK_ADDRESSES.split(',').map((addr) => addr.trim())
        : DEFAULT_APPROVAL_SPENDERS);

    this.approvalSpenders = spenderCandidates
      .map((addr) => this.normalizeAddress(addr))
      .filter((addr): addr is string => Boolean(addr));

    if (this.approvalTokenAddress && this.approvalSpenders.length > 0) {
      console.log(
        `SafeExecutorService: default approvals configured for token ${this.approvalTokenAddress} -> ${this.approvalSpenders.join(
          ', '
        )}`
      );
    } else {
      console.warn(
        'SafeExecutorService: default approvals disabled (token or spender list missing)'
      );
    }
  }

  private static resolveForceGasLimit(
    provided?: bigint | number | string
  ): bigint | null {
    const envValue = process.env.SAFE_FORCE_GAS_LIMIT || process.env.SAFE_TX_GAS_LIMIT;
    const candidate = provided ?? (envValue ? envValue : undefined);

    if (candidate === undefined || candidate === null) {
      return null;
    }

    try {
      const asBigInt =
        typeof candidate === 'bigint'
          ? candidate
          : typeof candidate === 'number'
            ? BigInt(Math.floor(candidate))
            : BigInt(candidate);

      return asBigInt > 0n ? asBigInt : null;
    } catch {
      console.warn(
        'SafeExecutorService: Unable to parse force gas limit value. Proceeding without forcing gas.'
      );
      return null;
    }
  }

  private static normalizeAddress(address?: string | null): string | null {
    if (!address) {
      return null;
    }
    try {
      return ethers.getAddress(address);
    } catch {
      return null;
    }
  }

  /**
   * Get the executor address
   */
  static getExecutorAddress(): string {
    if (!this.executorAddress) {
      throw new Error('Executor not initialized');
    }
    return this.executorAddress;
  }

  /**
   * Deploy a Safe wallet for a Solana user
   * This will create a new Safe wallet owned by the executor
   * The Safe address is deterministic based on the Solana address
   * 
   * @param solanaAddress The Solana user's address (base58 string)
   * @param registerInRegistry Whether to register the Safe in the registry contract
   * @returns The deployed Safe wallet address
   */
  static async deploySafeForSolanaUser(
    solanaAddress: string,
    registerInRegistry: boolean = true
  ): Promise<string> {
    if (!this.executorPrivateKey || !this.executorAddress) {
      throw new Error('Executor not initialized. Call initialize() first.');
    }

    const provider = new ethers.JsonRpcProvider(this.rpcUrl);
    
    // First check if Safe is already registered in registry
    if (registerInRegistry) {
      try {
        const registeredSafe = await SafeRegistryService.getSafeAddressForSolanaUser(
          solanaAddress,
          provider
        );
        
        if (registeredSafe) {
          // Verify it exists on-chain
          const code = await provider.getCode(registeredSafe);
          if (code !== '0x' && code !== '') {
            console.log(`Safe already registered at ${registeredSafe} for Solana user ${solanaAddress}`);
            await this.ensureDefaultApprovals(solanaAddress, registeredSafe);
            return registeredSafe;
          }
        }
      } catch (error) {
        console.warn('Error checking registry:', error);
      }
    }

    // Create viem account from private key
    const account = privateKeyToAccount(this.executorPrivateKey!);

    // Create viem clients
    const publicClient = createPublicClient({
      chain: base,
      transport: http(this.rpcUrl),
    });

    const walletClient = createWalletClient({
      chain: base,
      transport: http(this.rpcUrl),
      account,
    });

    // Deploy Safe using the predicted address
    // We need to deploy manually using Safe's factory with a salt that includes Solana address
    // For now, we'll use the derived address and deploy via Safe SDK with a unique configuration
    // that includes the Solana address in the salt
    
    // Convert Solana address to bytes32 for salt
    const solanaBytes32 = solanaAddressToBytes32(solanaAddress);
    
    // Create a unique salt from the full Solana address (use entire 32 bytes to avoid collisions)
    const saltNonce = BigInt(ethers.hexlify(solanaBytes32));
    
    // Create Safe client with saltNonce to ensure unique address per Solana user
    const safeClientConfig: any = {
      provider: this.rpcUrl,
      signer: this.executorPrivateKey!,
      safeOptions: {
        owners: [this.executorAddress as Address],
        threshold: 1,
        saltNonce: saltNonce.toString(), // Use Solana address as salt nonce for uniqueness
      },
    };

    // Add API key if available
    if (this.safeApiKey) {
      safeClientConfig.apiKey = this.safeApiKey;
    }

    const safeClient = await createSafeClient(safeClientConfig);

    // Get the predicted Safe address (will be updated with actual address from event if deployment succeeds)
    let safeAddress = await safeClient.getAddress();
    
    // Check if Safe already exists on-chain
    let code = await provider.getCode(safeAddress);
    if (code === '0x' || code === '') {
      // Safe doesn't exist, deploy it using the Safe SDK's deployment mechanism
      // The Safe SDK should handle deployment when we create the client with safeOptions
      // But we need to trigger it explicitly
      console.log(`Deploying Safe wallet at ${safeAddress} for Solana user ${solanaAddress}...`);
      
      try {
        // Use the Safe SDK's internal deployment mechanism
        // The Safe SDK will deploy the Safe when we send the first transaction
        // But we need to ensure the Safe is deployed first
        // Let's use the Safe SDK's deploy method if available, or use the factory directly
        
        // Try to get the Safe client's deploy method or use factory
        // For now, we'll use a workaround: create a Safe transaction that will trigger deployment
        // The Safe SDK should handle this automatically
        
        // Actually, we need to use the Safe factory contract directly
        // Safe factory address on Base: 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2 (same as other chains)
        const SAFE_FACTORY_ADDRESS = '0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2';
        
        // Safe factory ABI for createProxyWithNonce
        const FACTORY_ABI = [
          'function createProxyWithNonce(address _singleton, bytes initializer, uint256 saltNonce) returns (address proxy)',
          'function proxyCreationCode() view returns (bytes)',
          'event ProxyCreation(address proxy, address singleton)',
        ];
        
        const factory = new ethers.Contract(
          SAFE_FACTORY_ADDRESS,
          FACTORY_ABI,
          new ethers.Wallet(this.executorPrivateKey! as string, provider)
        );
        
        // Get the Safe singleton address (Safe master copy)
        // On Base, it should be the same as other chains: 0x3E5c63644E683549055b9Be8653de26E0B4CD36E
        const SAFE_SINGLETON = '0x3E5c63644E683549055b9Be8653de26E0B4CD36E';
        
        // Encode the setup function call for Safe initialization
        // setup(address[] _owners, uint256 _threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)
        const setupAbi = [
          'function setup(address[] _owners, uint256 _threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)',
        ];
        const safeInterface = new ethers.Interface(setupAbi);
        const initializer = safeInterface.encodeFunctionData('setup', [
          [this.executorAddress], // owners
          1, // threshold
          ethers.ZeroAddress, // to
          '0x', // data
          ethers.ZeroAddress, // fallbackHandler
          ethers.ZeroAddress, // paymentToken
          0, // payment
          ethers.ZeroAddress, // paymentReceiver
        ]);
        
        // Deploy using the factory with the saltNonce
        // Convert saltNonce to string for the contract call
        const saltNonceStr = saltNonce.toString();
        console.log(`Calling factory.createProxyWithNonce with saltNonce: ${saltNonceStr}...`);
        const deployTx = await factory.createProxyWithNonce(
          SAFE_SINGLETON,
          initializer,
          saltNonceStr
        );
        
        console.log(`Deployment transaction sent: ${deployTx.hash}`);
        console.log(`Waiting for transaction confirmation...`);
        
        // Wait for transaction to be mined with multiple confirmations
        // Wait for at least 1 confirmation to ensure finalization
        const receipt = await deployTx.wait(1);
        
        if (receipt && receipt.status === 1) {
          console.log(`Transaction confirmed in block ${receipt.blockNumber}`);
          
          // Extract the actual SCW address from the ProxyCreation event in the receipt logs
          const factoryInterface = new ethers.Interface(FACTORY_ABI);
          const PROXY_CREATION_EVENT_SIGNATURE = '0x4f51faf6c4561ff95f067657e43439f0f856d97c04d9ec9070a6199ad418e235';
          
          let actualSafeAddress: string | null = null;
          
          // Search for ProxyCreation event in the receipt logs
          for (const log of receipt.logs || []) {
            // Verify the log is from the factory contract and is a ProxyCreation event
            if (
              log.address &&
              ethers.getAddress(log.address) === ethers.getAddress(SAFE_FACTORY_ADDRESS) &&
              log.topics &&
              log.topics[0] === PROXY_CREATION_EVENT_SIGNATURE
            ) {
              try {
                // Decode the event
                const decoded = factoryInterface.parseLog({
                  topics: log.topics,
                  data: log.data,
                });
                
                if (decoded && decoded.name === 'ProxyCreation') {
                  // Extract the proxy address from the event
                  actualSafeAddress = decoded.args.proxy as string;
                  console.log(`Found ProxyCreation event: SCW address = ${actualSafeAddress}`);
                  break;
                }
              } catch (error) {
                console.warn(`Failed to decode ProxyCreation event: ${error}`);
                // Continue searching other logs
              }
            }
          }
          
          // Use the actual address from the event if found, otherwise fall back to predicted address
          if (actualSafeAddress) {
            safeAddress = ethers.getAddress(actualSafeAddress);
            console.log(`Using SCW address from ProxyCreation event: ${safeAddress}`);
          } else {
            console.warn(`ProxyCreation event not found in logs, using predicted address: ${safeAddress}`);
          }
          
          // Wait a bit for the contract code to be available on all nodes
          console.log(`Waiting for contract code to be available...`);
          await new Promise(resolve => setTimeout(resolve, 3000));
          
          // Verify the Safe was actually deployed with retries
          let retries = 5;
          let deployed = false;
          while (retries > 0) {
            code = await provider.getCode(safeAddress);
            if (code !== '0x' && code !== '') {
              deployed = true;
              break;
            }
            retries--;
            if (retries > 0) {
              console.log(`Safe code not available yet, retrying... (${retries} retries left)`);
              await new Promise(resolve => setTimeout(resolve, 2000));
            }
          }
          
          if (deployed) {
            console.log(`✅ Safe wallet deployed at ${safeAddress}`);
            console.log(`   Transaction: ${receipt.hash}`);
            console.log(`   Block: ${receipt.blockNumber}`);
          } else {
            throw new Error(`Safe deployment transaction succeeded but Safe not found at ${safeAddress} after retries`);
          }
        } else {
          throw new Error(`Safe deployment transaction failed with status: ${receipt?.status}`);
        }
      } catch (error: any) {
        console.error(`❌ Failed to deploy Safe wallet: ${error.message}`);
        throw new Error(`Failed to deploy Safe wallet: ${error.message}`);
      }
    } else {
      console.log(`Safe already exists at ${safeAddress} for Solana user ${solanaAddress}`);
    }
    
    // Final verification: ensure Safe is deployed before proceeding
    code = await provider.getCode(safeAddress);
    if (code === '0x' || code === '') {
      throw new Error(`Safe wallet not deployed at ${safeAddress}. Cannot proceed.`);
    }
    
    console.log(`Safe wallet address: ${safeAddress} for Solana user ${solanaAddress}`);

    // Register in registry if requested
    if (registerInRegistry) {
      await this.registerSafeInRegistry(solanaAddress, safeAddress);
    }

    await this.ensureDefaultApprovals(solanaAddress, safeAddress);
    return safeAddress;
  }

  /**
   * Register a Safe wallet in the registry contract
   */
  private static async registerSafeInRegistry(
    solanaAddress: string,
    safeAddress: string
  ): Promise<void> {
    if (!SafeRegistryService.getRegistryAddress()) {
      console.warn('Registry not initialized, skipping registration');
      return;
    }

    const provider = new ethers.JsonRpcProvider(this.rpcUrl);
    
    // Check if already registered
    try {
      const registeredSafe = await SafeRegistryService.getSafeAddressForSolanaUser(
        solanaAddress,
        provider
      );
      
      if (registeredSafe && registeredSafe.toLowerCase() === safeAddress.toLowerCase()) {
        console.log(`Safe ${safeAddress} already registered for Solana user ${solanaAddress}`);
        return;
      }
      
      // Check if this Safe address is registered to a different Solana address
      const registeredSolana = await SafeRegistryService.getSolanaAddressForSafe(
        safeAddress,
        provider
      );
      
      if (registeredSolana) {
        // Safe is already registered to a different Solana address
        console.log(`Safe ${safeAddress} is already registered to a different Solana address`);
        // If it's registered to this Solana address (but we got a different safe address above),
        // or if it's registered to a completely different Solana address, we can't register it
        return;
      }
    } catch (error) {
      console.warn('Error checking registry before registration:', error);
      // Continue - we'll try to register anyway
    }

    const signer = new ethers.Wallet(this.executorPrivateKey! as string, provider);

    // Retry registration with exponential backoff (up to 3 attempts)
    let registrationAttempts = 0;
    const maxRegistrationAttempts = 3;
    let lastError: any = null;

    while (registrationAttempts < maxRegistrationAttempts) {
      try {
        registrationAttempts++;
        console.log(`Registering Safe ${safeAddress} for Solana user ${solanaAddress} in registry (attempt ${registrationAttempts}/${maxRegistrationAttempts})...`);
        
        const tx = await SafeRegistryService.registerSafe(
          solanaAddress,
          safeAddress,
          signer
        );
        
        // Wait for transaction with timeout (60 seconds)
        let timeoutId: NodeJS.Timeout | null = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('Transaction wait timeout after 60 seconds')), 60000);
        });
        
        try {
          const receipt = await Promise.race([
            tx.wait(),
            timeoutPromise,
          ]);
          
          if (timeoutId) {
            clearTimeout(timeoutId);
          }
          
          if (receipt && receipt.status === 1) {
            console.log(`✅ Registered Safe ${safeAddress} for Solana user ${solanaAddress} in registry`);
            console.log(`   Transaction: ${receipt.hash}`);
            console.log(`   Block: ${receipt.blockNumber}`);
            return;
          } else {
            throw new Error(`Transaction failed with status: ${receipt?.status}`);
          }
        } finally {
          if (timeoutId) {
            clearTimeout(timeoutId);
          }
        }
      } catch (error: any) {
        lastError = error;
        
        // Check if error is due to already being registered
        if (
          error?.message?.includes('already registered') ||
          error?.code === 'CALL_EXCEPTION' ||
          error?.message?.includes('Safe already registered')
        ) {
          // Verify it's actually registered
          try {
            const registeredSafe = await SafeRegistryService.getSafeAddressForSolanaUser(
              solanaAddress,
              provider
            );
            if (registeredSafe && registeredSafe.toLowerCase() === safeAddress.toLowerCase()) {
              console.log(`✅ Safe ${safeAddress} already registered for Solana user ${solanaAddress}`);
              return;
            }
          } catch (verifyError) {
            // Continue to retry if verification fails
          }
        }

        // If this is the last attempt, log error but continue (Safe is deployed and can be used)
        if (registrationAttempts >= maxRegistrationAttempts) {
          console.error(`❌ Failed to register Safe in registry after ${maxRegistrationAttempts} attempts:`, error);
          // Don't throw - log error but continue, as the Safe is deployed and can still be used
          console.warn(`⚠️  Continuing without registry registration. Safe ${safeAddress} is deployed and can be used.`);
          return;
        }

        // Wait before retrying with exponential backoff
        const delayMs = 2000 * Math.pow(1.5, registrationAttempts - 1);
        console.warn(`⚠️  Registration attempt ${registrationAttempts} failed: ${error.message || String(error)}`);
        console.log(`   Retrying in ${delayMs}ms...`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }

    // This should never be reached, but just in case
    if (lastError) {
      console.error(`❌ Failed to register Safe in registry after ${maxRegistrationAttempts} attempts`);
      console.warn(`⚠️  Continuing without registry registration. Safe ${safeAddress} is deployed and can be used.`);
    }
  }

  private static async ensureDefaultApprovals(
    solanaAddress: string,
    safeAddress: string
  ): Promise<void> {
    if (!this.approvalTokenAddress || this.approvalSpenders.length === 0) {
      return;
    }

    const normalizedSafe = ethers.getAddress(safeAddress);
    if (this.approvalsInFlight.has(normalizedSafe)) {
      await this.approvalsInFlight.get(normalizedSafe);
      return;
    }

    const job = this.ensureDefaultApprovalsInternal(solanaAddress, normalizedSafe).finally(() => {
      this.approvalsInFlight.delete(normalizedSafe);
    });
    this.approvalsInFlight.set(normalizedSafe, job);
    await job;
  }

  private static async ensureDefaultApprovalsInternal(
    solanaAddress: string,
    safeAddress: string
  ): Promise<void> {
    if (!this.approvalTokenAddress) {
      return;
    }

    try {
      const provider = new ethers.JsonRpcProvider(this.rpcUrl);
      const tokenContract = new ethers.Contract(this.approvalTokenAddress, ERC20_APPROVE_ABI, provider);
      const spendersNeedingApproval: string[] = [];

      for (const spender of this.approvalSpenders) {
        try {
          const allowance: bigint = await tokenContract.allowance(safeAddress, spender);
          if (allowance === MAX_UINT256) {
            continue;
          }
        } catch (error) {
          console.warn(
            `Unable to read allowance for Safe ${safeAddress} -> ${spender}: ${(error as Error).message}`
          );
          continue;
        }
        spendersNeedingApproval.push(spender);
      }

      if (spendersNeedingApproval.length === 0) {
        return;
      }

      console.log(
        `Granting unlimited allowance from Safe ${safeAddress} to ${spendersNeedingApproval.join(', ')}`
      );

      const safeClient = await this.createSafeClientForAddress(safeAddress);
      const transactions = spendersNeedingApproval.map((spender) => ({
        to: this.approvalTokenAddress as Address,
        data: APPROVAL_INTERFACE.encodeFunctionData('approve', [spender, MAX_UINT256]) as `0x${string}`,
        value: '0',
      }));

      const result = await safeClient.send({
        transactions,
        ...(this.forceGasLimit ? { gasLimit: this.forceGasLimit.toString() } : {}),
      });

      const txHash =
        result.transactions?.ethereumTxHash ||
        result.transactions?.safeTxHash ||
        (result as any).ethereumTxHash ||
        (result as any).transactionHash;

      if (txHash) {
        console.log(
          `Unlimited allowance transaction submitted for Safe ${safeAddress} (Solana user ${solanaAddress}): ${txHash}`
        );
      }
    } catch (error) {
      console.error(
        `Failed to grant default approvals for Safe ${safeAddress}: ${(error as Error).message}`
      );
    }
  }

  /**
   * Ensure infinite allowance for a specific token/spender pair
   * This is called before executing transactions that require token approvals
   * 
   * @param solanaAddress The Solana user's address
   * @param tokenAddress The ERC20 token address
   * @param spenderAddress The spender address that needs approval
   * @param requiredAmount Optional minimum required amount (if provided, checks if current allowance is sufficient)
   * @returns Promise that resolves when allowance is ensured
   */
  static async ensureAllowance(
    solanaAddress: string,
    tokenAddress: string,
    spenderAddress: string,
    requiredAmount?: bigint
  ): Promise<void> {
    if (!this.executorPrivateKey || !this.executorAddress) {
      throw new Error('Executor not initialized');
    }

    const safeAddress = await this.getOrCreateSafeForSolanaUser(solanaAddress);
    const normalizedToken = ethers.getAddress(tokenAddress);
    const normalizedSpender = ethers.getAddress(spenderAddress);
    const normalizedSafe = ethers.getAddress(safeAddress);

    // Create a unique key for this allowance check to prevent duplicate approvals
    const allowanceKey = `${normalizedSafe}:${normalizedToken}:${normalizedSpender}`;
    
    if (this.approvalsInFlight.has(allowanceKey)) {
      await this.approvalsInFlight.get(allowanceKey);
      return;
    }

    const job = this.ensureAllowanceInternal(
      solanaAddress,
      safeAddress,
      normalizedToken,
      normalizedSpender,
      requiredAmount
    ).finally(() => {
      this.approvalsInFlight.delete(allowanceKey);
    });
    
    this.approvalsInFlight.set(allowanceKey, job);
    await job;
  }

  private static async ensureAllowanceInternal(
    solanaAddress: string,
    safeAddress: string,
    tokenAddress: string,
    spenderAddress: string,
    requiredAmount?: bigint
  ): Promise<void> {
    try {
      const provider = new ethers.JsonRpcProvider(this.rpcUrl);
      const tokenContract = new ethers.Contract(tokenAddress, ERC20_APPROVE_ABI, provider);
      
      let currentAllowance: bigint;
      try {
        currentAllowance = await tokenContract.allowance(safeAddress, spenderAddress);
      } catch (error) {
        console.warn(
          `Unable to read allowance for Safe ${safeAddress} -> ${spenderAddress} (token ${tokenAddress}): ${(error as Error).message}`
        );
        // If we can't read allowance, try to grant it anyway
        currentAllowance = 0n;
      }

      // Check if allowance is sufficient
      if (requiredAmount !== undefined) {
        if (currentAllowance >= requiredAmount) {
          console.log(
            `Allowance sufficient: Safe ${safeAddress} has ${currentAllowance.toString()} allowance for ${spenderAddress} (required: ${requiredAmount.toString()})`
          );
          return;
        }
      } else {
        // If no required amount specified, check if already has infinite allowance
        if (currentAllowance === MAX_UINT256) {
          console.log(
            `Infinite allowance already granted: Safe ${safeAddress} -> ${spenderAddress} (token ${tokenAddress})`
          );
          return;
        }
      }

      console.log(
        `Granting infinite allowance from Safe ${safeAddress} to ${spenderAddress} for token ${tokenAddress} (current: ${currentAllowance.toString()})`
      );

      const safeClient = await this.createSafeClientForAddress(safeAddress);
      const approveTx = {
        to: tokenAddress as Address,
        data: APPROVAL_INTERFACE.encodeFunctionData('approve', [spenderAddress, MAX_UINT256]) as `0x${string}`,
        value: '0',
      };

      const result = await safeClient.send({
        transactions: [approveTx],
        ...(this.forceGasLimit ? { gasLimit: this.forceGasLimit.toString() } : {}),
      });

      const txHash =
        result.transactions?.ethereumTxHash ||
        result.transactions?.safeTxHash ||
        (result as any).ethereumTxHash ||
        (result as any).transactionHash;

      if (!txHash) {
        throw new Error('Allowance transaction submitted but no transaction hash returned');
      }

      console.log(
        `✅ Allowance transaction submitted for Safe ${safeAddress} (Solana user ${solanaAddress}): ${txHash}`
      );

      // Wait for transaction confirmation to ensure allowance is set before proceeding
      // This prevents race conditions where the next transaction executes before allowance is confirmed
      try {
        const provider = new ethers.JsonRpcProvider(this.rpcUrl);
        console.log(`⏳ Waiting for allowance transaction confirmation...`);
        const receipt = await provider.waitForTransaction(txHash, 1,  60000); // Wait up to 60 seconds
        
        if (receipt && receipt.status === 1) {
          console.log(`✅ Allowance transaction confirmed in block ${receipt.blockNumber}`);
        } else {
          throw new Error(`Allowance transaction failed with status: ${receipt?.status}`);
        }
      } catch (error: any) {
        // If we can't wait for confirmation, log warning but don't fail
        // The transaction was submitted, so it should go through
        console.warn(
          `⚠️  Could not confirm allowance transaction ${txHash}: ${error.message}. Proceeding anyway.`
        );
      }
    } catch (error) {
      console.error(
        `Failed to grant allowance for Safe ${safeAddress} -> ${spenderAddress} (token ${tokenAddress}): ${(error as Error).message}`
      );
      throw error;
    }
  }

  private static async createSafeClientForAddress(
    safeAddress: string
  ): Promise<SafeClient> {
    if (!this.executorPrivateKey || !this.executorAddress) {
      throw new Error('Executor not initialized');
    }

    const safeClientConfig: any = {
      provider: this.rpcUrl,
      signer: this.executorPrivateKey!,
      chainId: CHAIN_ID,
      safeAddress: safeAddress as Address,
      safeOptions: {
        owners: [this.executorAddress as Address],
        threshold: 1,
      },
    };

    if (this.safeApiKey) {
      safeClientConfig.apiKey = this.safeApiKey;
    }

    return createSafeClient(safeClientConfig);
  }

  /**
   * Get or create a Safe wallet for a Solana user
   * This is the main entry point for getting a Safe address
   */
  static async getOrCreateSafeForSolanaUser(
    solanaAddress: string
  ): Promise<string> {
    const provider = new ethers.JsonRpcProvider(this.rpcUrl);

    // First check registry
    try {
      const registeredSafe = await SafeRegistryService.getSafeAddressForSolanaUser(
        solanaAddress,
        provider
      );
      
      if (registeredSafe) {
        // Verify it exists on-chain
        const code = await provider.getCode(registeredSafe);
        if (code !== '0x' && code !== '') {
          await this.ensureDefaultApprovals(solanaAddress, registeredSafe);
          return registeredSafe;
        }
      }
    } catch (error) {
      console.warn('Error checking registry:', error);
    }

    // If not found, deploy it
    return await this.deploySafeForSolanaUser(solanaAddress, true);
  }

  /**
   * Relay a transaction from a Solana user's Safe wallet
   * The executor signs and executes the transaction on behalf of the Safe
   * 
   * @param solanaAddress The Solana user's address
   * @param to The target contract address
   * @param data The calldata to execute
   * @param value Optional ETH value to send
   * @returns Transaction hash
   */
  static async relayTransaction(
    solanaAddress: string,
    to: string,
    data: string,
    value: bigint | string = '0'
  ): Promise<string> {
    // Get or create the Safe wallet for this Solana user
    let safeAddress = await this.getOrCreateSafeForSolanaUser(solanaAddress);

    // Create viem account from private key
    const account = privateKeyToAccount(this.executorPrivateKey!);

    // Create viem clients
    const publicClient = createPublicClient({
      chain: base,
      transport: http(this.rpcUrl),
    });

    const walletClient = createWalletClient({
      chain: base,
      transport: http(this.rpcUrl),
      account,
    });

    // Create Safe client for this specific Safe wallet
    // We need to provide both safeAddress and safeOptions (owners/threshold) for the SDK to sign properly
    const safeClientConfig: any = {
      provider: this.rpcUrl,
      signer: this.executorPrivateKey!,
      chainId: CHAIN_ID,
      safeAddress: safeAddress as Address, // Use the deployed Safe address
      safeOptions: {
        owners: [this.executorAddress as Address], // Provide owners for signing
        threshold: 1, // Provide threshold for signing
      },
    };

    // Add API key if available
    if (this.safeApiKey) {
      safeClientConfig.apiKey = this.safeApiKey;
    }

    const safeClient = await createSafeClient(safeClientConfig);

    // Verify the Safe address matches
    const clientSafeAddress = await safeClient.getAddress();
    if (clientSafeAddress.toLowerCase() !== safeAddress.toLowerCase()) {
      throw new Error(`Safe address mismatch: expected ${safeAddress}, got ${clientSafeAddress}`);
    }

    // Send the transaction through Safe
    // Convert value to string (Safe SDK expects string for value)
    const valueStr = typeof value === 'bigint' ? value.toString() : value;
    const result = await safeClient.send({
      transactions: [{
        to: to as Address,
        data: data as `0x${string}`,
        value: valueStr as any, // Safe SDK may expect string or bigint, using any to handle both
      }],
      ...(this.forceGasLimit ? { gasLimit: this.forceGasLimit.toString() } : {}),
    });

    // Safe SDK returns ethereumTxHash (on-chain tx) or safeTxHash (Safe tx)
    const txHash = result.transactions?.ethereumTxHash || result.transactions?.safeTxHash;
    if (!txHash) {
      throw new Error('Transaction failed: no transaction hash returned');
    }

    console.log(`Relayed transaction from Safe ${safeAddress} for Solana user ${solanaAddress}`);
    return txHash;
  }

  /**
   * Get Safe client for a specific Solana user's Safe wallet
   */
  static async getSafeClientForSolanaUser(
    solanaAddress: string
  ): Promise<SafeClient> {
    if (!this.executorPrivateKey || !this.executorAddress) {
      throw new Error('Executor not initialized');
    }

    // Get or create the Safe wallet
    const safeAddress = await this.getOrCreateSafeForSolanaUser(solanaAddress);

    // Create viem account from private key
    const account = privateKeyToAccount(this.executorPrivateKey!);

    // Create viem clients
    const publicClient = createPublicClient({
      chain: base,
      transport: http(this.rpcUrl),
    });

    const walletClient = createWalletClient({
      chain: base,
      transport: http(this.rpcUrl),
      account,
    });

    // Create Safe client for the deployed Safe
    // We need to provide both safeAddress and safeOptions (owners/threshold) for the SDK to sign properly
    const safeClientConfig: any = {
      provider: this.rpcUrl,
      signer: this.executorPrivateKey!,
      chainId: CHAIN_ID,
      safeAddress: safeAddress as Address, // Use the deployed Safe address
      safeOptions: {
        owners: [this.executorAddress as Address], // Provide owners for signing
        threshold: 1, // Provide threshold for signing
      },
    };

    // Add API key if available
    if (this.safeApiKey) {
      safeClientConfig.apiKey = this.safeApiKey;
    }

    const safeClient = await createSafeClient(safeClientConfig);

    return safeClient;
  }
}


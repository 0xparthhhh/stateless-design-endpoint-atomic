import { ethers } from 'ethers';
import { ActionType, DecodedAction } from '../types/actionStandard';

const DEFAULT_USDC_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const DEFAULT_OPTION_BOOK_ADDRESSES = [
  '0xA63D2717538834E553cbe811B04a17eC748D71FB',
  '0xd58b814C7Ce700f251722b5555e25aE0fa8169A1',
];

const ERC20_ABI = [
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
] as const;

const OPTION_BOOK_ABI = [
  'function fillOrder((address maker,uint256 orderExpiryTimestamp,address collateral,bool isCall,address priceFeed,address implementation,bool isLong,uint256 maxCollateralUsable,uint256[] strikes,uint256 expiry,uint256 price,uint256 numContracts,bytes extraOptionData) order, bytes signature, address referrer) returns (address)',
] as const;

const optionBookInterface = new ethers.Interface(OPTION_BOOK_ABI);
const erc20Interface = new ethers.Interface(ERC20_ABI);
const FILL_ORDER_SELECTOR = optionBookInterface.getFunction('fillOrder')!.selector.toLowerCase();
const ERC20_TRANSFER_SELECTOR = erc20Interface.getFunction('transfer')!.selector.toLowerCase();

const USDC_DECIMALS = 6n;
const PRICE_DECIMALS = 8n;
const PREMIUM_DENOMINATOR = 10n ** PRICE_DECIMALS;

const normalizeAddress = (address: string | undefined | null): string | null => {
  if (!address) return null;
  try {
    return ethers.getAddress(address);
  } catch {
    return null;
  }
};

const resolvedUSDCAddress =
  normalizeAddress(process.env.USDC_ADDRESS ?? process.env.USDC_TOKEN_ADDRESS) ??
  normalizeAddress(DEFAULT_USDC_ADDRESS)!;

const resolvedOptionBookAddresses = (() => {
  const envValue = process.env.OPTION_BOOK_ADDRESSES;
  const list = envValue
    ? envValue
        .split(',')
        .map((addr) => normalizeAddress(addr.trim()))
        .filter((addr): addr is string => Boolean(addr))
    : DEFAULT_OPTION_BOOK_ADDRESSES.map((addr) => normalizeAddress(addr)!).filter(Boolean);
  return new Set(list.map((addr) => addr.toLowerCase()));
})();

export interface PreflightCheckContext {
  provider: ethers.Provider;
  safeAddress: string;
  action: DecodedAction;
}

export interface AllowanceRequirement {
  tokenAddress: string;
  spenderAddress: string;
  requiredAmount?: bigint;
}

export interface PreflightCheckResult {
  passed: boolean;
  logs: string[];
  failures: string[];
  allowanceRequirements: AllowanceRequirement[];
}

export async function runPreflightChecks({
  provider,
  safeAddress,
  action,
}: PreflightCheckContext): Promise<PreflightCheckResult> {
  const logs: string[] = [];
  const failures: string[] = [];
  const allowanceRequirements: AllowanceRequirement[] = [];
  const checksumSafe = ethers.getAddress(safeAddress);

  const safeBalance = await provider.getBalance(checksumSafe);
  logs.push(
    `SCW ${checksumSafe} ETH balance: ${ethers.formatEther(safeBalance)} (required: ${ethers.formatEther(action.value)} for value transfer)`
  );

  if (action.value > 0n && safeBalance < action.value) {
    failures.push(
      `Insufficient ETH in SCW. Needed ${ethers.formatEther(action.value)}, available ${ethers.formatEther(safeBalance)}`
    );
  }

  if (action.actionType === ActionType.TRANSFER_ERC20) {
    await checkErc20Transfer(provider, checksumSafe, action, logs, failures);
  }

  if (await isFillOrderCall(action)) {
    await checkFillOrderRequirements(provider, checksumSafe, action, logs, failures, allowanceRequirements);
  }

  return {
    passed: failures.length === 0,
    logs,
    failures,
    allowanceRequirements,
  };
}

async function checkErc20Transfer(
  provider: ethers.Provider,
  safeAddress: string,
  action: DecodedAction,
  logs: string[],
  failures: string[]
) {
  const selector = action.data.slice(0, 10).toLowerCase();
  if (selector !== ERC20_TRANSFER_SELECTOR) {
    return;
  }

  try {
    const decoded = erc20Interface.decodeFunctionData('transfer', action.data);
    const amount = BigInt(decoded[1]);
    const tokenContract = new ethers.Contract(action.target, ERC20_ABI, provider);
    const balance: bigint = await tokenContract.balanceOf(safeAddress);
    logs.push(
      `SCW ${safeAddress} token balance (${action.target}): ${balance.toString()} (requested transfer: ${amount.toString()})`
    );

    if (balance < amount) {
      failures.push(
        `Insufficient token balance. Safe holds ${balance.toString()} units of ${action.target}, requires ${amount.toString()}`
      );
    }
  } catch (error) {
    logs.push(`Skipping ERC20 transfer balance check due to decode error: ${(error as Error).message}`);
  }
}

async function checkFillOrderRequirements(
  provider: ethers.Provider,
  safeAddress: string,
  action: DecodedAction,
  logs: string[],
  failures: string[],
  allowanceRequirements: AllowanceRequirement[]
) {
  try {
    const decoded = optionBookInterface.decodeFunctionData('fillOrder', action.data);
    const order = decoded[0];
    const price = BigInt(order.price);
    const numContracts = BigInt(order.numContracts);
    const premiumRequired = (price * numContracts) / PREMIUM_DENOMINATOR;

    const usdcContract = new ethers.Contract(resolvedUSDCAddress, ERC20_ABI, provider);
    const usdcBalance: bigint = await usdcContract.balanceOf(safeAddress);
    const allowance: bigint = await usdcContract.allowance(safeAddress, action.target);

    logs.push(
      `SCW USDC balance: ${formatToken(usdcBalance, USDC_DECIMALS)} (required premium: ${formatToken(
        premiumRequired,
        USDC_DECIMALS
      )})`
    );
    logs.push(
      `SCW -> ${action.target} USDC allowance: ${formatToken(allowance, USDC_DECIMALS)} (required: ${formatToken(
        premiumRequired,
        USDC_DECIMALS
      )})`
    );

    if (usdcBalance < premiumRequired) {
      failures.push(
        `Insufficient USDC balance. Need ${formatToken(premiumRequired, USDC_DECIMALS)}, have ${formatToken(
          usdcBalance,
          USDC_DECIMALS
        )}`
      );
    }

    // Instead of failing on insufficient allowance, add it to requirements
    // The action processor will grant it before execution
    if (allowance < premiumRequired) {
      logs.push(
        `⚠️  USDC allowance insufficient (${formatToken(allowance, USDC_DECIMALS)} < ${formatToken(premiumRequired, USDC_DECIMALS)}). Will grant infinite allowance before execution.`
      );
      allowanceRequirements.push({
        tokenAddress: resolvedUSDCAddress,
        spenderAddress: action.target,
        requiredAmount: premiumRequired,
      });
    }
  } catch (error) {
    failures.push(`Failed to decode OptionBook fillOrder payload: ${(error as Error).message}`);
  }
}

async function isFillOrderCall(action: DecodedAction): Promise<boolean> {
  if (action.actionType !== ActionType.EXECUTE) {
    return false;
  }

  if (!resolvedOptionBookAddresses.has(action.target.toLowerCase())) {
    return false;
  }

  return action.data.toLowerCase().startsWith(FILL_ORDER_SELECTOR);
}

function formatToken(amount: bigint, decimals: bigint): string {
  const divisor = 10n ** decimals;
  const whole = amount / divisor;
  const remainder = amount % divisor;
  if (remainder === 0n) {
    return `${whole.toString()}`;
  }
  const remainderStr = remainder.toString().padStart(Number(decimals), '0').replace(/0+$/, '');
  return `${whole.toString()}.${remainderStr}`;
}


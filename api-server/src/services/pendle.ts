import { ethers } from "ethers";
import { DEXConfigManager } from "../config/dex";

export interface PendlePTSwapParams {
  router: string;
  inputToken: string;
  market: string; // Pendle market address
  amountIn: bigint;
  minAmountOut: bigint;
  recipient: string;
  deadline?: number;
}

/**
 * Pendle Swap Service
 * Generates calldata for Pendle PT swaps on Arbitrum
 */
export class PendleService {
  // Pendle Router ABI
  private static readonly PENDLE_ROUTER_ABI = [
    "function swapExactTokenForPt(uint256 exactAmountIn, uint256 minAmountOut, address input, address market, address receiver, uint256 deadline) external returns (uint256 netPtOut, uint256 netSyFee)",
  ];

  /**
   * Build Pendle PT swap calldata (token to PT)
   * @param params - PT swap parameters
   * @param routerOverride - Optional router override (uses configured router if not provided)
   * @returns Calldata for Pendle PT swap
   */
  static buildPTSwapCalldata(
    params: PendlePTSwapParams,
    routerOverride?: string
  ): string {
    const { inputToken, market, amountIn, minAmountOut, recipient, deadline } = params;
    const router = routerOverride || params.router || DEXConfigManager.getPendleRouter();

    const iface = new ethers.Interface(this.PENDLE_ROUTER_ABI);

    const deadlineValue = deadline || Math.floor(Date.now() / 1000) + 1800; // 30 minutes default

    const calldata = iface.encodeFunctionData("swapExactTokenForPt", [
      amountIn,
      minAmountOut,
      inputToken,
      market,
      recipient,
      deadlineValue,
    ]);

    return calldata;
  }

  /**
   * Build ERC20 approval calldata
   * @param tokenAddress - Token contract address
   * @param spender - Spender address (Pendle router)
   * @param amount - Amount to approve (default: MaxUint256)
   * @returns Approval calldata
   */
  static buildApprovalCalldata(
    tokenAddress: string,
    spender: string,
    amount: bigint = ethers.MaxUint256
  ): string {
    const iface = new ethers.Interface([
      "function approve(address spender, uint256 amount) external returns (bool)",
    ]);

    return iface.encodeFunctionData("approve", [spender, amount]);
  }
}

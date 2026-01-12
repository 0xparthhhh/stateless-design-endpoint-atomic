import { ZeroXService } from "../services/zeroX";
import { PendleService } from "../services/pendle";
import { ethers } from "ethers";
import { ChainConfigManager } from "../config/chains";
import { TokenConfigManager } from "../config/tokens";
import { DEXConfigManager } from "../config/dex";

export interface SwapCalldataResult {
  zeroXSwap: {
    calldata: string;
    router: string;
    buyAmount: string;
  };
  pendleApproval: {
    calldata: string;
    target: string;
  };
  pendleSwap: {
    calldata: string;
    router: string;
  };
}

/**
 * Build complete swap calldata for USDT → sUSDAI → PT flow
 * Uses 0x for USDT → sUSDAI, then Pendle for sUSDAI → PT
 */
export class SwapCalldataBuilder {
  /**
   * Build swap calldata for USDT → PT via 0x + Pendle
   * @param evmAddress - EVM address that will execute the swaps
   * @param amountIn - Amount of USDT to swap (in token units, e.g., "1000000" for 1 USDT with 6 decimals)
   * @param market - Pendle market address for PT swap
   * @param slippageBps - Slippage in basis points (default: 50 = 0.5%)
   * @param destinationChainId - Optional: override destination chain (uses configured chain if not provided)
   * @returns Complete swap calldata (0x swap + Pendle approval + Pendle swap)
   */
  static async buildUSDTToPTSwap(
    evmAddress: string,
    amountIn: string,
    market: string,
    slippageBps: number = 50,
    destinationChainId?: string
  ): Promise<SwapCalldataResult> {
    // Get destination chain configuration
    const destinationChain = destinationChainId
      ? ChainConfigManager.getChain(destinationChainId)
      : ChainConfigManager.getDestinationChain();
    
    if (!destinationChain.chainId) {
      throw new Error(`Destination chain must have chainId`);
    }

    // Get token addresses for destination chain
    const USDT_ADDRESS = TokenConfigManager.getTokenAddressForChain(
      destinationChain.id,
      "USDT"
    );
    const SUSDAI_ADDRESS = TokenConfigManager.getTokenAddressForChain(
      destinationChain.id,
      "sUSDAI"
    );

    // Get Pendle router for destination chain
    const PENDLE_ROUTER = DEXConfigManager.getPendleRouterForChain(destinationChain.id);

    const amountInBN = BigInt(amountIn);

    // Step 1: Get 0x swap calldata (USDT → sUSDAI)
    const zeroXSwap = await ZeroXService.getSwapCalldata(
      USDT_ADDRESS,
      SUSDAI_ADDRESS,
      amountIn,
      evmAddress,
      destinationChain.id // Pass chain ID for API call
    );

    // Step 2: Calculate Pendle swap parameters
    // We'll use the buyAmount from 0x swap as input for Pendle
    // Apply slippage to the 0x output to get minimum for Pendle
    const sUSDAAmountBN = BigInt(zeroXSwap.buyAmount);
    const minPTOut = sUSDAAmountBN - (sUSDAAmountBN * BigInt(slippageBps) / 10000n);

    // Step 3: Build Pendle approval calldata (approve sUSDAI to Pendle router)
    const pendleApproval = {
      calldata: PendleService.buildApprovalCalldata(
        SUSDAI_ADDRESS,
        PENDLE_ROUTER,
        sUSDAAmountBN // Approve the exact amount from 0x swap
      ),
      target: SUSDAI_ADDRESS,
    };

    // Step 4: Build Pendle swap calldata (sUSDAI → PT)
    const pendleSwap = {
      calldata: PendleService.buildPTSwapCalldata({
        router: PENDLE_ROUTER,
        inputToken: SUSDAI_ADDRESS,
        market,
        amountIn: sUSDAAmountBN,
        minAmountOut: minPTOut,
        recipient: evmAddress,
      }),
      router: PENDLE_ROUTER,
    };

    return {
      zeroXSwap,
      pendleApproval,
      pendleSwap,
    };
  }
}


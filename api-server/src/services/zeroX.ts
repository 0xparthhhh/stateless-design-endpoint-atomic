import { ethers } from "ethers";
import fetch from "node-fetch";
import { ChainConfigManager } from "../config/chains";
import { DEXConfigManager } from "../config/dex";

export interface ZeroXQuoteResponse {
  transaction?: {
    to: string;
    data: string;
    value: string;
    gas: string;
  };
  buyAmount?: string;
  sellAmount?: string;
  permit2?: any;
  [key: string]: any;
}

/**
 * 0x Swap Service
 * Fetches swap calldata from 0x API for Arbitrum
 */
export class ZeroXService {
  /**
   * Fetch 0x Permit2 swap quote (calldata only, no signature needed)
   * @param sellToken - Token to sell (e.g., USDT)
   * @param buyToken - Token to buy (e.g., sUSDAI)
   * @param sellAmount - Amount to sell (in token units)
   * @param taker - Taker address (recipient of buy token)
   * @returns Swap calldata and router address
   */
  static async getSwapCalldata(
    sellToken: string,
    buyToken: string,
    sellAmount: string,
    taker: string,
    chainId?: string // Optional: override destination chain
  ): Promise<{ calldata: string; router: string; buyAmount: string }> {
    // Use provided chain or default to configured destination chain
    const destinationChain = chainId
      ? ChainConfigManager.getChain(chainId)
      : ChainConfigManager.getDestinationChain();
    
    if (!destinationChain.chainId) {
      throw new Error(`Destination chain must have chainId`);
    }
    
    const zeroXAPIBase = chainId
      ? DEXConfigManager.getZeroXAPIEndpointForChain(chainId)
      : DEXConfigManager.getZeroXAPIEndpoint();
    
    const ZEROX_API_KEY = process.env.ZEROX_API_KEY || "";
    
    const url = new URL(`${zeroXAPIBase}/swap/permit2/quote`);
    url.searchParams.set("chainId", destinationChain.chainId.toString());
    url.searchParams.set("sellToken", sellToken);
    url.searchParams.set("buyToken", buyToken);
    url.searchParams.set("sellAmount", sellAmount);
    url.searchParams.set("taker", taker);
    url.searchParams.set("recipient", taker);

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        "0x-api-key": ZEROX_API_KEY,
        "0x-version": "v2",
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`0x API error (${response.status}): ${errorText}`);
    }

    const quote: ZeroXQuoteResponse = await response.json();
    const calldata = quote.transaction?.data || quote.data;
    const router = quote.transaction?.to || quote.to;
    const buyAmount = quote.buyAmount || "0";

    if (!calldata || !router) {
      throw new Error("0x quote response missing transaction data or router address");
    }

    return { calldata, router, buyAmount };
  }
}

